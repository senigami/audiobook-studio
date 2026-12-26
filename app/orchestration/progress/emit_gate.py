"""Emit rate-limit gate for the progress service.

Split out of ``ProgressService`` (LF-6, simplification/04_large_file_splits.md).
Mixed into ``ProgressService`` via ``EmitGateMixin`` so ``self._lock``,
``self.monotonic_clock``, ``self.min_progress_delta``, ``self.max_silence_seconds``,
``self._last_payload_by_job``, and ``self._last_emit_tick_by_job`` stay
``ProgressService`` instance attributes set in its ``__init__`` — no behavior
change, no lock-ordering change. The D7 leaf-lock constraint (this code must
never call ``get_jobs()`` / anything that acquires ``_STATE_LOCK`` while
holding ``self._lock``) is preserved verbatim.
"""

from __future__ import annotations

from collections import OrderedDict

_TERMINAL = frozenset({"done", "failed", "cancelled"})
# "completed" is the status ChapterSynthesisTask sends straight to the service.
# It ends a frame stream, but may not follow another terminal frame (a late
# completed after a cancel must not publish).
_ENDS_STREAM = _TERMINAL | {"completed"}
_MAY_FOLLOW_TERMINAL = _TERMINAL | {"queued", "preparing"}
# Statuses that start a job over and so lift its terminal latch (#336).
_REENTRY = frozenset({"queued", "preparing"})
# Bound on the terminal latch. The oldest entry is evicted first; an evicted
# job is one whose terminal frame is thousands of jobs in the past.
TERMINAL_LATCH_CAP = 4096


def _final_status(status: object) -> object:
    """The terminal a status counts as: "completed" is the task-level "done"."""
    return "done" if status == "completed" else status


def _revives_terminal(previous: dict[str, object] | None, payload: dict[str, object]) -> bool:
    """Only a reset leaves a terminal state; ``force`` does not change that."""
    if previous is None or previous.get("status") not in _ENDS_STREAM:
        return False
    return payload.get("status") not in _MAY_FOLLOW_TERMINAL


class EmitGateMixin:
    """Atomic emit-gate: decide whether to emit AND reserve throttle state."""

    # --- Terminal latch (#336) ---------------------------------------------
    # The first terminal status of a job is final. ``_terminal_latch`` maps a
    # job id to that status (``OrderedDict`` for bounded FIFO eviction) and is
    # fed by both frame producers: ``publish()`` through ``_claim_emit_slot``
    # and the websocket path through ``observe_status``. Once latched, only a
    # re-entry (queued/preparing) or a repeat of the SAME terminal status
    # passes; a different terminal (failed or done after cancelled) and every
    # running/progress frame are dropped. Deleting a job does not clear it, so
    # a late publish cannot resurrect a deleted row. ``_lock`` guards it (D7
    # leaf lock: nothing here calls into state_jobs).

    def _terminal_latch_store(self) -> "OrderedDict[str, object]":
        latch = getattr(self, "_terminal_latch", None)
        if latch is None:
            latch = OrderedDict()
            self._terminal_latch = latch
        return latch

    def _latch_blocks_unlocked(self, job_id: str, status: object) -> bool:
        if status in _REENTRY:
            return False
        latched = self._terminal_latch_store().get(job_id)
        if latched is None:
            return False
        return _final_status(status) != latched

    def _record_status_unlocked(self, job_id: str, status: object) -> None:
        latch = self._terminal_latch_store()
        if status in _REENTRY:
            latch.pop(job_id, None)
        elif status in _ENDS_STREAM and job_id not in latch:
            latch[job_id] = _final_status(status)
            while len(latch) > TERMINAL_LATCH_CAP:
                latch.popitem(last=False)

    def terminal_status(self, job_id: str) -> object | None:
        """The latched terminal status of a job, or ``None`` when not latched."""
        with self._lock:
            return self._terminal_latch_store().get(str(job_id))

    def blocks_after_terminal(self, job_id: str, status: object) -> bool:
        """True when a frame with ``status`` must be dropped: the job already
        reached a different terminal status and ``status`` is not a re-entry."""
        with self._lock:
            return self._latch_blocks_unlocked(str(job_id), status)

    def observe_status(self, job_id: str, status: object) -> bool:
        """Check-and-feed for producers outside ``publish()`` (the websocket
        path). Returns True when the frame must be dropped; otherwise records a
        terminal status (or lifts the latch on a re-entry) and returns False."""
        job_id = str(job_id)
        with self._lock:
            if self._latch_blocks_unlocked(job_id, status):
                return True
            self._record_status_unlocked(job_id, status)
            return False

    def latch_terminal(self, job_id: str, status: object) -> None:
        """Latch ``status`` for a job when it is terminal and none is latched."""
        with self._lock:
            if status in _ENDS_STREAM:
                self._record_status_unlocked(str(job_id), status)

    def clear_terminal_latch(self, job_id: str | None = None) -> None:
        """Drop the latch for one job, or for every job (full state reset)."""
        with self._lock:
            latch = self._terminal_latch_store()
            if job_id is None:
                latch.clear()
            else:
                latch.pop(str(job_id), None)

    def _claim_emit_slot(
        self,
        payload: dict[str, object],
        *,
        allow_progress_regression: bool = False,
        force: bool = False,
    ) -> tuple[bool, dict[str, object] | None]:
        """Atomically decide whether to emit AND reserve the throttle state.

        Both the emit decision and the state reservation happen inside a single
        ``self._lock`` acquisition:
          1. Read the current ``previous`` snapshot and ``last_emit_tick``.
          2. Run ``_should_emit_unlocked`` against those snapshots.
          3. If emitting: write both ``_last_emit_tick_by_job`` AND
             ``_last_payload_by_job`` under the same lock acquisition.

        Writing ``_last_payload_by_job`` inside the claim ensures that a
        concurrent thread for the same job_id sees the *new* payload as its
        ``previous`` when it enters the gate, not the stale pre-emit value.
        This closes the double-emit race: the second thread compares its
        candidate against the already-claimed payload; if they are identical
        (or below the progress/ETA delta thresholds) it returns False.

        D7 constraint: NO ``get_jobs()`` / ``state_jobs`` call inside this
        critical section.  Only ``_last_payload_by_job``, ``_last_emit_tick_by_job``,
        and ``self.monotonic_clock()`` are touched inside the lock.

        Args:
            payload: The candidate payload dict (already enriched by ``enrich()``).
            allow_progress_regression: Passed through to ``_should_emit_unlocked``.
            force: When ``True`` the throttle/change-detection gates are bypassed.

        Returns:
            ``(should_emit, previous)`` — when ``should_emit`` is ``True`` the
            caller must emit; ``previous`` is the PRE-CLAIM snapshot needed by
            the segment-transition and status-change logic in ``publish()``
            (i.e. the state that existed before we reserved the slot).
        """
        job_id = str(payload["job_id"])
        with self._lock:
            previous = self._last_payload_by_job.get(job_id)
            last_emit_tick = self._last_emit_tick_by_job.get(job_id)
            status = payload.get("status")

            # #336: the first terminal status is final (see _terminal_latch).
            if self._latch_blocks_unlocked(job_id, status):
                return False, previous
            if status in _REENTRY:
                self._record_status_unlocked(job_id, status)

            if _revives_terminal(previous, payload):
                return False, previous

            if force:
                # Reserve both tick and payload atomically.
                self._last_emit_tick_by_job[job_id] = float(self.monotonic_clock())
                self._last_payload_by_job[job_id] = payload
                self._record_status_unlocked(job_id, status)
                return True, previous

            should = self._should_emit_unlocked(
                payload=payload,
                previous=previous,
                last_emit_tick=last_emit_tick,
                allow_progress_regression=allow_progress_regression,
            )
            if should:
                # Reserve tick AND payload so a racing same-job thread sees both.
                # D7: monotonic_clock is injected (no lock nesting); no state_jobs call.
                self._last_emit_tick_by_job[job_id] = float(self.monotonic_clock())
                self._last_payload_by_job[job_id] = payload
                self._record_status_unlocked(job_id, status)
            return should, previous

    def _should_emit_unlocked(
        self,
        *,
        payload: dict[str, object],
        previous: dict[str, object] | None,
        last_emit_tick: float | None,
        allow_progress_regression: bool = False,
    ) -> bool:
        """Core emit-gate logic operating on already-snapshotted state.

        Called INSIDE ``self._lock`` from ``_claim_emit_slot``.  Must NOT
        acquire any other lock or call ``get_jobs()`` / any ``state_jobs``
        function (D7).

        Returns:
            bool: ``True`` when the payload should be emitted.
        """
        if previous is None:
            return True

        self._apply_progress_regression_guard(
            payload=payload,
            previous=previous,
            allow_progress_regression=allow_progress_regression,
        )

        if _revives_terminal(previous, payload):
            return False

        if payload.get("status") != previous.get("status"):
            return True
        if payload.get("reason_code") != previous.get("reason_code"):
            return True
        if payload.get("message") != previous.get("message"):
            return True
        if payload.get("started_at") != previous.get("started_at"):
            return True
        if payload.get("active_render_batch_id") != previous.get("active_render_batch_id"):
            return True
        if payload.get("active_segment_id") != previous.get("active_segment_id"):
            return True
        if payload.get("active_render_batch_progress") != previous.get("active_render_batch_progress"):
            previous_batch_progress = previous.get("active_render_batch_progress")
            current_batch_progress = payload.get("active_render_batch_progress")
            if isinstance(previous_batch_progress, (int, float)) and isinstance(current_batch_progress, (int, float)):
                if abs(float(current_batch_progress) - float(previous_batch_progress)) >= self.min_progress_delta:
                    return True
            elif previous_batch_progress != current_batch_progress:
                return True

        if payload.get("active_segment_progress") != previous.get("active_segment_progress"):
            previous_seg_progress = previous.get("active_segment_progress")
            current_seg_progress = payload.get("active_segment_progress")
            if isinstance(previous_seg_progress, (int, float)) and isinstance(current_seg_progress, (int, float)):
                if abs(float(current_seg_progress) - float(previous_seg_progress)) >= self.min_progress_delta:
                    return True
            elif previous_seg_progress != current_seg_progress:
                return True
        previous_segment_eta = previous.get("active_segment_eta_seconds")
        current_segment_eta = payload.get("active_segment_eta_seconds")
        if isinstance(previous_segment_eta, int) and isinstance(current_segment_eta, int):
            if abs(current_segment_eta - previous_segment_eta) >= 1:
                return True
        elif current_segment_eta is not None and previous_segment_eta != current_segment_eta:
            return True
        # Confidence changes gradually as the maturity ring fills (§4A.5 cold-start).
        # The maturity factor increments in steps of 1/N_MATURE (= 0.2 with N=5),
        # so consecutive cold frames can differ by ~0.2 per step.  Only treat a
        # confidence shift as meaningful when it exceeds 0.25 — large enough to skip
        # the natural cold-start increment but small enough to surface real transitions
        # (e.g. a large c_fresh decay or a convergence/divergence event).
        _MIN_CONF_DELTA: float = 0.25
        prev_conf = previous.get("eta_confidence")
        curr_conf = payload.get("eta_confidence")
        if isinstance(prev_conf, float) and isinstance(curr_conf, float):
            if abs(curr_conf - prev_conf) >= _MIN_CONF_DELTA:
                return True
        elif curr_conf != prev_conf:
            return True

        previous_progress = previous.get("progress")
        current_progress = payload.get("progress")
        if isinstance(previous_progress, (int, float)) and isinstance(current_progress, (int, float)):
            if abs(float(current_progress) - float(previous_progress)) >= self.min_progress_delta:
                return True

        previous_eta = previous.get("eta_seconds")
        current_eta = payload.get("eta_seconds")
        if isinstance(previous_eta, int) and isinstance(current_eta, int):
            if abs(current_eta - previous_eta) >= 1:
                return True

        now = float(self.monotonic_clock())
        if last_emit_tick is None:
            return True
        return (now - last_emit_tick) >= self.max_silence_seconds

    def _apply_progress_regression_guard(
        self,
        *,
        payload: dict[str, object],
        previous: dict[str, object],
        allow_progress_regression: bool,
    ) -> None:
        """Clamp backward progress unless the caller explicitly allows it."""
        if allow_progress_regression:
            return

        previous_progress = previous.get("progress")
        current_progress = payload.get("progress")
        if payload.get("status") == "queued":
            return
        if not isinstance(previous_progress, (int, float)):
            return
        if not isinstance(current_progress, (int, float)):
            return
        if current_progress >= previous_progress:
            return

        payload["progress"] = previous_progress
