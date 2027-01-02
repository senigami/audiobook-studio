"""Progress service boundary.

This module owns weighted progress math, ETA smoothing, and meaningful-event
gating for the live websocket path.
"""

from __future__ import annotations

import threading
from collections import OrderedDict
import time
import sys
from collections.abc import Callable, Mapping

from .broadcaster import broadcast_progress
from .emit_gate import EmitGateMixin
from .enrich import EnrichMixin
from .eta import (
    BracketedEtaTracker,
    EtaSampleRing,
    estimate_eta_seconds,
)
from .reconciliation import reconcile_work_item

# Upstream: the orchestrator and orchestration.tasks. Downstream: reconciliation, eta, and the
# broadcaster. Intent is to avoid app.api.routers/app.engines/app.db.queue direct imports, but
# note this module already makes lazy, function-local imports of
# app.api.routers.voices_helpers._voice_job_title and app.engines.behavior.DEFAULT_BASELINE_ENGINE_CPS
# for voice-test title/CPS lookups (pre-existing drift, not enforced here — see BE-2).


def _resolve_source(default: str, depth: int = 1) -> str:
    try:
        while True:
            frame = sys._getframe(depth)
            module = frame.f_globals.get("__name__", "")
            function = frame.f_code.co_name
            if module == "app.orchestration.progress.service" or function in ("publish", "_build_progress_payload"):
                depth += 1
                continue
            if module and function:
                return f"{module}.{function}"
            depth += 1
    except (AttributeError, ValueError):
        return default


class ProgressService(EmitGateMixin, EnrichMixin):
    """Progress-service entry points.

    Intended flow:
    - reconcile work before execution
    - compute weighted progress and ETA
    - broadcast normalized progress events
    """

    def __init__(
        self,
        *,
        reconcile_fn,
        eta_fn,
        broadcaster,
        monotonic_clock: Callable[[], float] | None = None,
        wall_clock: Callable[[], float] | None = None,
        min_progress_delta: float = 0.01,
        max_silence_seconds: float = 10.0,
    ):
        self.reconcile_fn = reconcile_fn
        self.eta_fn = eta_fn
        self.broadcaster = broadcaster
        self.monotonic_clock = monotonic_clock or time.monotonic
        self.wall_clock = wall_clock or time.time
        self.min_progress_delta = max(0.0, float(min_progress_delta))
        self.max_silence_seconds = float(max_silence_seconds)
        self._last_payload_by_job: dict[str, dict[str, object]] = {}
        self._last_emit_tick_by_job: dict[str, float] = {}
        self._last_progress_by_job: dict[str, float] = {}
        # Per-job ETA velocity sample ring for §4A.2 numeric confidence.
        self._eta_rings: dict[str, EtaSampleRing] = {}
        # Per-segment ETA velocity sample ring for §4A.3 composition (Task 006-A).
        # Keyed by active_segment_id.  Guards: same _lock, same D7 constraints.
        self._segment_eta_rings: dict[str, EtaSampleRing] = {}
        # Per-job index: maps job_id → set of segment_ids whose rings are owned by that job.
        # Used to evict segment rings when a job re-queues (same _lock guards this dict).
        self._job_segment_ids: dict[str, set[str]] = {}
        # Per-segment baseline confidence (c_base), FIXED at segment start (§4A.10).
        # Keyed by active_segment_id; computed once from the engine's historical
        # sample count, then reused for the segment's lifetime.  Same _lock guards.
        self._segment_base_conf: dict[str, float] = {}
        # Per-segment baseline speed, fixed for the segment's life (None: never timed).
        self._segment_base_spc: dict[str, float | None] = {}
        # Per-job timestamp of last ETA sample (wall seconds).
        self._eta_last_sample_time: dict[str, float] = {}
        # W-PAR task 013: per-job BracketedEtaTracker (§4A.11), lazily created
        # at the job's first real segment completion. Keyed by job_id; evicted
        # alongside the other per-job ETA state on queued/terminal cleanup.
        self._bracket_trackers: dict[str, BracketedEtaTracker] = {}
        # Per-job cache of pool (engine) -> declared concurrency cap, populated
        # as each segment STARTS (in enrich()) so the tracker can be
        # constructed with real caps at first completion instead of the
        # tracker's own conservative cap=1 default for an unconfigured pool.
        self._bracket_pool_caps: dict[str, dict[str, int]] = {}
        # Per-segment wall-clock start time (segment_id -> wall seconds),
        # set once at first observation and consumed (popped) at the
        # segment's completion to compute `wall_seconds` for record_completion.
        self._segment_start_wall: dict[str, float] = {}
        # RLock guards per-job state R-M-W (leaf lock — MUST NOT be held while
        # calling into app.db.state_jobs or any function that acquires _STATE_LOCK;
        # the D7 deadlock constraint).
        self._lock = threading.RLock()
        # #336 terminal latch: job_id -> first terminal status (EmitGateMixin).
        self._terminal_latch: OrderedDict[str, object] = OrderedDict()

    def reconcile(
        self,
        *,
        job_id: str,
        task_revision_id: str,
        artifact_hash: str | None = None,
        scope: str = "job",
        requested_revision: Mapping[str, object] | None = None,
        artifact_manifest: object | None = None,
        artifact_lookup: Callable[[dict[str, object]], object | None] | None = None,
    ) -> dict[str, object]:
        """Reconcile queued work with current revision-safe artifacts.

        Args:
            job_id: Stable job identifier being reconciled.
            task_revision_id: Revision identifier that the job intends to
                satisfy.
            artifact_hash: Optional artifact hash already linked to the job.
            scope: Requested work scope such as job, chapter, block, or export.
            requested_revision: Revision context used to validate artifacts.
            artifact_manifest: Optional manifest already resolved by caller.
            artifact_lookup: Optional callback used to resolve a manifest when
                the caller only has a job snapshot or identifier context.

        Returns:
            dict[str, object]: Reconciliation result payload.
        """
        return self.reconcile_fn(
            job_id=job_id,
            task_revision_id=task_revision_id,
            artifact_hash=artifact_hash,
            scope=scope,
            requested_revision=requested_revision,
            artifact_manifest=artifact_manifest,
            artifact_lookup=artifact_lookup,
        )

    def estimate_eta(
        self,
        *,
        job_id: str,
        completed_units: int,
        total_units: int,
        observed_cps: float | None = None,
    ) -> int | None:
        """Estimate ETA from current progress and historical throughput.

        Args:
            job_id: Stable job identifier being estimated.
            completed_units: Number of completed progress units.
            total_units: Total number of progress units.
        observed_cps: Optional observed characters-per-second or equivalent
            throughput measurement from the active run.

        Returns:
            int | None: Estimated remaining seconds, or None when insufficient
            data is available.
        """
        return self.eta_fn(
            completed_units=completed_units,
            total_units=total_units,
            observed_cps=observed_cps,
        )

    def publish(
        self,
        *,
        job_id: str,
        status: str,
        scope: str = "job",
        parent_job_id: str | None = None,
        chapter_id: str | None = None,
        progress: float | None = None,
        eta_seconds: int | None = None,
        eta_confidence: str | float | None = None,
        message: str | None = None,
        reason_code: str | None = None,
        waiting_reason: str | None = None,
        started_at: float | None = None,
        updated_at: float | None = None,
        active_render_batch_id: str | None = None,
        active_render_batch_progress: float | None = None,
        active_segment_eta_seconds: int | None = None,
        active_segment_id: str | None = None,
        active_segment_progress: float | None = None,
        has_segment_support: bool | None = None,
        render_group_count: int | None = None,
        completed_render_groups: int | None = None,
        active_render_group_index: int | None = None,
        total_render_weight: int | None = None,
        completed_render_weight: int | None = None,
        active_render_group_weight: int | None = None,
        grouped_progress: float | None = None,
        source: str | None = None,
        allow_progress_regression: bool = False,
        force: bool = False,
        eta_updated_at: float | None = None,
        char_count: int | None = None,
        indeterminate: bool | None = None,
        loading_elapsed_seconds: float | None = None,
        ephemeral: bool = False,
        engine_id: str | None = None,
        job_kind: str | None = None,
    ) -> dict[str, object] | None:
        """Publish normalized progress updates for queue and chapter surfaces.

        Args:
            job_id: Stable job identifier being updated.
            status: Canonical live job status.
            scope: Normalized event scope.
            parent_job_id: Optional parent task/job identifier.
            chapter_id: Optional chapter identifier.
            progress: Optional normalized progress percentage or ratio.
            eta_seconds: Optional remaining seconds estimate.
            eta_confidence: Optional ETA confidence hint.
            message: Optional user-facing status message.
            reason_code: Optional machine-readable reason for the current state.
            waiting_reason: Optional resource wait explanation for queue UI.
            started_at: Optional run start timestamp.
            updated_at: Optional event timestamp.
            active_render_batch_id: Optional active grouped-render identifier.
            active_render_batch_progress: Optional progress for the active batch.
            allow_progress_regression: Allow an explicit recovery/reset event to
                move progress backward instead of clamping to the previous floor.
            force: Emit even if the payload is unchanged.
            ephemeral: Synthetic fan-out child context (W-PAR 008, Finding A):
                suppress every JOB-scoped emission (jobs.lifecycle, queue.items,
                chapters.progress) — those must come only from the durable
                parent — while still emitting the SEGMENT-scoped frames
                (segments.progress ticks and the prev→new SEGMENT_SAVED
                transition), which are keyed by real segment ids and carry the
                live per-segment progress bar.
            engine_id: Optional active engine identifier for this job (W-PAR
                task 013 — feeds the per-pool key for `BracketedEtaTracker`
                bracket wiring; also read by the existing §4A.10 segment
                decay-handoff baseline lookup). Also the queue.items ``engine``
                of a job whose row does not exist yet (#337).
            job_kind: What the job does (#337, ``app.db.job_kind``). Used for
                the queue.items ``kind`` when the job row carries none yet.

        Returns:
            dict[str, object] | None: The emitted payload, or ``None`` when the
            update was coalesced as non-meaningful.
        """
        # Prevent status rollback to preparing if synthesis has already started.
        # D7 leaf-lock: snapshot _last_payload_by_job — no state_jobs call inside.
        with self._lock:
            previous = self._last_payload_by_job.get(job_id)
        if not allow_progress_regression and previous and previous.get("started_at") is not None and status == "preparing":
            status = "running"

        lifecycle_status = status
        if status == "finalizing":
            status = "running"
        payload = self._build_progress_payload(
            job_id=job_id,
            scope=scope,
            parent_job_id=parent_job_id,
            status=status,
            progress=progress,
            eta_seconds=eta_seconds,
            eta_confidence=eta_confidence,
            message=message,
            reason_code=reason_code,
            waiting_reason=waiting_reason,
            started_at=started_at,
            updated_at=updated_at,
            active_render_batch_id=active_render_batch_id,
            active_render_batch_progress=active_render_batch_progress,
            active_segment_eta_seconds=active_segment_eta_seconds,
            active_segment_id=active_segment_id,
            active_segment_progress=active_segment_progress,
            render_group_count=render_group_count,
            completed_render_groups=completed_render_groups,
            active_render_group_index=active_render_group_index,
            total_render_weight=total_render_weight,
            completed_render_weight=completed_render_weight,
            active_render_group_weight=active_render_group_weight,
            grouped_progress=grouped_progress,
            source=source,
            eta_updated_at=eta_updated_at,
            char_count=char_count,
            indeterminate=indeterminate,
            loading_elapsed_seconds=loading_elapsed_seconds,
            engine_id=engine_id,
        )

        # Atomic emit gate (FIX 8): claim the emit slot atomically so two threads
        # publishing the same job simultaneously cannot both pass the gate.
        # _claim_emit_slot checks _should_emit conditions AND writes
        # _last_emit_tick_by_job in ONE lock acquisition — no get_jobs/state_jobs
        # call inside (D7).  The returned `previous` snapshot is the pre-commit
        # value needed for segment-transition and status-change logic below.
        should_emit, previous = self._claim_emit_slot(
            payload, allow_progress_regression=allow_progress_regression, force=force,
        )
        if not should_emit:
            return None

        prev_status = previous.get("status") if previous else None
        status_changed = (prev_status != status)
        prev_active_segment_id = previous.get("active_segment_id") if previous else None
        new_active_segment_id = payload.get("active_segment_id")

        inferred_has_segment_support = any(
            value is not None
            for value in (
                active_segment_id,
                active_segment_eta_seconds,
                active_segment_progress,
            )
        ) or scope == "segment"
        resolved_has_segment_support = (
            inferred_has_segment_support
            if has_segment_support is None
            else bool(has_segment_support)
        )

        if (status_changed or previous is None) and not ephemeral:
            from app.api.contracts.events import build_job_lifecycle_event  # noqa: PLC0415
            lifecycle_event = build_job_lifecycle_event(
                job_id=job_id,
                status=lifecycle_status,
                reason_code=reason_code or waiting_reason,
                message=message,
                project_id=parent_job_id,
                chapter_id=chapter_id,
                parent_job_id=parent_job_id,
                source=payload.get("source"),
                started_at=started_at,
                updated_at=updated_at,
                has_segment_support=resolved_has_segment_support,
                confidence=payload.get("eta_confidence"),
            )
            self.broadcaster(payload=lifecycle_event, channel="jobs")

        # queue.items is the frontend's sole row-status AND progress authority
        # (live-events.md §"Queue row authority"); chapters.progress is overlay
        # only. Orchestrated transitions suppress the legacy ws job listener
        # (skip_job_updated), so the queue row must be mirrored here.
        #
        # Cadence: emit on a status change, OR on a REAL progress advance (≥ the
        # ≥1% emit-delta) for chapter/job scope. We deliberately do NOT emit on
        # ETA-only / confidence-only / silence-heartbeat frames (same percent):
        # those re-anchor the frontend lane and ratchet/jitter the displayed
        # percent past real progress. The displayed percent must change only on
        # real progress or real segment start/stop. Segment-scope ticks never
        # touch the parent queue row (they drive the segment bar).
        _is_status_change = status_changed or previous is None
        _prev_progress = previous.get("progress") if previous else None
        _curr_progress = payload.get("progress")
        _progress_advanced = (
            scope != "segment"
            and isinstance(_prev_progress, (int, float))
            and isinstance(_curr_progress, (int, float))
            and abs(float(_curr_progress) - float(_prev_progress)) >= self.min_progress_delta
        )
        if scope != "voice_test" and not ephemeral and (_is_status_change or _progress_advanced):
            from app.api.contracts.events import build_queue_item_status_event  # noqa: PLC0415
            queue_status = {"completed": "done", "cancelling": "cancelled"}.get(status, status)
            existing_title = None
            existing_engine = None
            existing_kind = None
            try:
                from app.db.state import get_jobs  # noqa: PLC0415
                existing_job = get_jobs().get(job_id)
                if existing_job is not None:
                    existing_title = getattr(existing_job, "custom_title", None)
                    existing_engine = getattr(existing_job, "engine", None)
                    existing_kind = getattr(existing_job, "kind", None)
            except Exception:
                pass
            queue_event = build_queue_item_status_event(
                job_id=job_id,
                status=queue_status,
                progress=payload.get("progress") if payload.get("progress") is not None else 0.0,
                eta_seconds=payload.get("eta_seconds"),
                message=message,
                reason_code=reason_code,
                classification="job",
                project_id=parent_job_id,
                chapter_id=chapter_id,
                started_at=started_at,
                completed_at=self.wall_clock() if queue_status in ("done", "failed", "cancelled") else None,
                custom_title=existing_title,
                # #337: the first frame of a job whose row is not written yet
                # (a gateway job) carries the real engine id and its kind.
                engine=existing_engine or engine_id,
                kind=existing_kind or job_kind,
                source=payload.get("source"),
                has_segment_support=resolved_has_segment_support,
                confidence=payload.get("eta_confidence"),
                indeterminate=payload.get("indeterminate") if isinstance(payload.get("indeterminate"), bool) else None,
                loading_elapsed_seconds=payload.get("loading_elapsed_seconds"),
                eta_updated_at=payload.get("eta_updated_at") or payload.get("updated_at"),
            )
            self.broadcaster(payload=queue_event, channel="jobs")

        if prev_active_segment_id and prev_active_segment_id != new_active_segment_id:
            from app.api.contracts.events import build_segment_progress_event  # noqa: PLC0415
            seg_status = status if status in ("failed", "cancelled") else "done"
            seg_progress = 1.0
            seg_reason_code = "SEGMENT_SAVED" if seg_status == "done" else reason_code
            seg_event = build_segment_progress_event(
                segment_id=prev_active_segment_id,
                status=seg_status,
                progress=seg_progress,
                segment_index=previous.get("active_render_group_index") or active_render_group_index,
                segment_count=render_group_count or previous.get("render_group_count"),
                message=message,
                reason_code=seg_reason_code,
                job_id=job_id,
                chapter_id=chapter_id,
                project_id=parent_job_id,
                source=payload.get("source"),
                eta_seconds=None,
                has_segment_support=resolved_has_segment_support,
                # A saved/finished segment is fully known → confidence 1.0;
                # never the rising chapter-level eta_confidence (per-segment scope).
                confidence=1.0 if seg_status == "done" else payload.get("eta_confidence"),
            )
            self.broadcaster(payload=seg_event, channel="jobs")

            # W-PAR task 013: feed the just-finished segment into this job's
            # BracketedEtaTracker (§4A.11). Only real completions count — a
            # failed/cancelled segment carries no honest throughput signal, so
            # it is deliberately excluded from the rolling-throughput window.
            if seg_status == "done":
                seg_chars = previous.get("active_render_group_weight")
                with self._lock:
                    seg_start = self._segment_start_wall.pop(prev_active_segment_id, None)
                if (
                    isinstance(seg_chars, (int, float))
                    and seg_chars > 0
                    and seg_start is not None
                ):
                    seg_wall = max(0.0, self.wall_clock() - float(seg_start))
                    if seg_wall > 0:
                        pool = str(previous.get("engine_id") or previous.get("engine") or "default")
                        with self._lock:
                            tracker = self._bracket_trackers.get(job_id)
                            if tracker is None:
                                pool_caps = dict(self._bracket_pool_caps.get(job_id, {}))
                                tracker = BracketedEtaTracker(pool_caps=pool_caps)
                                self._bracket_trackers[job_id] = tracker
                            tracker.record_completion(
                                pool=pool, chars_completed=float(seg_chars), wall_seconds=seg_wall,
                            )

        # D7 leaf-lock: post-emit bookkeeping writes — no state_jobs call inside.
        with self._lock:
            self._last_payload_by_job[job_id] = payload
            self._last_emit_tick_by_job[job_id] = float(self.monotonic_clock())
            if isinstance(payload.get("progress"), (int, float)):
                self._last_progress_by_job[job_id] = float(payload["progress"])
            elif status == "queued":
                self._last_progress_by_job.pop(job_id, None)
            if status == "queued":
                self._last_payload_by_job.pop(job_id, None)
                self._eta_rings.pop(job_id, None)
                self._eta_last_sample_time.pop(job_id, None)
                # Clear per-segment rings owned by this job (Task 006-A cleanup).
                seg_ids = self._job_segment_ids.pop(job_id, set())
                for seg_id in seg_ids:
                    self._segment_eta_rings.pop(seg_id, None)
                    self._segment_base_conf.pop(seg_id, None)
                    self._segment_base_spc.pop(seg_id, None)
                    self._segment_start_wall.pop(seg_id, None)
                # W-PAR task 013: evict this job's bracket tracker + pool-cap cache.
                self._bracket_trackers.pop(job_id, None)
                self._bracket_pool_caps.pop(job_id, None)
            # FIX 3: terminal-status cleanup — evict per-job ETA state AFTER the
            # terminal frame has been emitted so done/failed/cancelled jobs don't
            # leak _eta_rings/_segment_eta_rings/_job_segment_ids for the lifetime
            # of the process.  Mirror of the queued-cleanup branch above.
            elif status in {"done", "failed", "cancelled"}:
                self._last_payload_by_job.pop(job_id, None)
                self._eta_rings.pop(job_id, None)
                self._eta_last_sample_time.pop(job_id, None)
                self._last_emit_tick_by_job.pop(job_id, None)
                self._last_progress_by_job.pop(job_id, None)
                seg_ids = self._job_segment_ids.pop(job_id, set())
                for seg_id in seg_ids:
                    self._segment_eta_rings.pop(seg_id, None)
                    self._segment_base_conf.pop(seg_id, None)
                    self._segment_base_spc.pop(seg_id, None)
                    self._segment_start_wall.pop(seg_id, None)
                # W-PAR task 013: evict this job's bracket tracker + pool-cap cache.
                self._bracket_trackers.pop(job_id, None)
                self._bracket_pool_caps.pop(job_id, None)

        # 1. Segment progress tick (first)
        if new_active_segment_id is not None or scope == "segment":
            from app.api.contracts.events import build_segment_progress_event  # noqa: PLC0415
            seg_p = payload.get("active_segment_progress") if new_active_segment_id is not None else payload.get("progress")
            if seg_p is None:
                seg_p = 0.0
            segment_eta_seconds = (
                payload.get("active_segment_eta_seconds")
                if new_active_segment_id is not None
                else payload.get("eta_seconds")
            )
            seg_event = build_segment_progress_event(
                segment_id=new_active_segment_id or job_id,
                status=status,
                progress=seg_p,
                segment_index=active_render_group_index,
                segment_count=render_group_count,
                message=message,
                reason_code=reason_code,
                job_id=job_id,
                chapter_id=chapter_id,
                project_id=parent_job_id,
                source=payload.get("source"),
                eta_seconds=segment_eta_seconds,
                updated_at=payload.get("updated_at"),
                has_segment_support=resolved_has_segment_support,
                eta_updated_at=payload.get("eta_updated_at"),
                # Per-segment confidence (resets per segment_id), falling back to
                # the chapter eta_confidence only when no active segment is present.
                confidence=(
                    payload.get("active_segment_eta_confidence")
                    if payload.get("active_segment_eta_confidence") is not None
                    else payload.get("eta_confidence")
                ),
                # W-MIX-LA 004: thread the load-window signal into the segment frame so
                # the frontend can drive the preparing pulse from a single atomic frame
                # (active_segment_id + indeterminate together).  Only present when the
                # orchestrator has set indeterminate=True (LOADING_MODEL window).
                indeterminate=payload.get("indeterminate") if isinstance(payload.get("indeterminate"), bool) else None,
                loading_elapsed_seconds=payload.get("loading_elapsed_seconds"),
            )
            self.broadcaster(payload=seg_event, channel="jobs")

        # 2. Voice test progress (second)
        if scope == "voice_test":
            from app.api.contracts.events import build_queue_item_status_event, build_voice_test_progress_event  # noqa: PLC0415
            from app.db.state import get_jobs  # noqa: PLC0415
            from app.api.routers.voices_helpers import _voice_job_title  # noqa: PLC0415

            existing_job = get_jobs().get(job_id)
            voice_name = "default"
            existing_started_at = None
            existing_completed_at = None
            existing_custom_title = None
            existing_engine = None
            existing_kind = None
            if existing_job:
                voice_name = existing_job.speaker_profile or "default"
                existing_started_at = existing_job.started_at
                existing_completed_at = existing_job.finished_at
                existing_custom_title = existing_job.custom_title
                existing_engine = existing_job.engine
                existing_kind = getattr(existing_job, "kind", None)

            resolved_custom_title = existing_custom_title or _voice_job_title(voice_name, action="Voice Test:", include_variant=False)
            resolved_engine = existing_engine or "voice_test"

            queue_event = build_queue_item_status_event(
                job_id=job_id,
                status=status,
                progress=payload.get("progress") if payload.get("progress") is not None else 0.0,
                eta_seconds=payload.get("eta_seconds"),
                message=message,
                reason_code=reason_code,
                classification="job",
                project_id=parent_job_id,
                chapter_id=chapter_id,
                started_at=started_at or existing_started_at,
                completed_at=existing_completed_at if status in ("done", "failed", "cancelled") else None,
                custom_title=resolved_custom_title,
                engine=resolved_engine,
                kind=existing_kind or job_kind or "voice_test",
                produced_audio_length=None,
                produced_chars=None,
                produced_segment_count=None,
                source=payload.get("source"),
                has_segment_support=resolved_has_segment_support,
                confidence=payload.get("eta_confidence"),
                eta_updated_at=payload.get("eta_updated_at") or payload.get("updated_at"),
            )
            self.broadcaster(payload=queue_event, channel="jobs")

            voice_event = build_voice_test_progress_event(
                voice_name=voice_name,
                status=status,
                progress=payload.get("progress") if payload.get("progress") is not None else 0.0,
                started_at=started_at or (existing_job.started_at if existing_job else None) or time.time(),
                job_id=job_id,
                message=message,
                source=payload.get("source"),
            )

            self.broadcaster(payload=voice_event, channel="jobs")

        # 3. Chapter progress (third)
        is_chapter_progress = (
            scope == "chapter"
            or (chapter_id is not None and scope != "segment")
            # A job for chosen lines that knows how much of them is done.
            or (chapter_id is not None and bool(total_render_weight))
        ) and not ephemeral
        if is_chapter_progress:
            from app.api.contracts.events import build_chapter_progress_event  # noqa: PLC0415

            # W-PAR task 013 (§4A.11): surface the bracketed throughput ETA
            # alongside the existing single-value eta_seconds. Only computed
            # once this job's tracker exists (i.e. at least one real segment
            # completion has been recorded) and never on a terminal frame —
            # mirrors the existing eta_seconds terminal-clear behavior just
            # above. Before 3 completions this yields eta_display=
            # "estimating…" with both bounds None — the tracker's own
            # no-fabrication guard — never a numeric bracket.
            bracket_result = None
            if status not in {"done", "failed", "cancelled"}:
                with self._lock:
                    tracker = self._bracket_trackers.get(job_id)
                if tracker is not None:
                    char_count = payload.get("char_count")
                    progress_val = payload.get("progress")
                    if (
                        isinstance(char_count, (int, float))
                        and char_count > 0
                        and isinstance(progress_val, (int, float))
                    ):
                        remaining_chars = max(0.0, float(char_count) * (1.0 - float(progress_val)))
                        bracket_result = tracker.bracket(remaining_chars=remaining_chars)

            chap_event = build_chapter_progress_event(
                chapter_id=chapter_id or "",
                status=status,
                progress=payload.get("progress") if payload.get("progress") is not None else 0.0,
                grouped_progress=payload.get("grouped_progress"),
                eta_seconds=payload.get("eta_seconds"),
                message=payload.get("message"),
                reason_code=payload.get("reason_code"),
                render_group_count=payload.get("render_group_count"),
                completed_render_groups=payload.get("completed_render_groups"),
                job_id=job_id,
                project_id=parent_job_id,
                source=payload.get("source"),
                updated_at=payload.get("updated_at"),
                has_segment_support=resolved_has_segment_support,
                eta_updated_at=payload.get("eta_updated_at"),
                confidence=payload.get("eta_confidence"),
                indeterminate=payload.get("indeterminate") if isinstance(payload.get("indeterminate"), bool) else None,
                loading_elapsed_seconds=payload.get("loading_elapsed_seconds"),
                eta_low_seconds=bracket_result.eta_low_seconds if bracket_result is not None else None,
                eta_high_seconds=bracket_result.eta_high_seconds if bracket_result is not None else None,
                eta_display=bracket_result.eta_display if bracket_result is not None else None,
            )
            self.broadcaster(payload=chap_event, channel="jobs")

        # D7 leaf-lock: final payload write — no state_jobs call inside.
        with self._lock:
            self._last_payload_by_job[job_id] = payload
        return payload


    def _normalize_monotonic_progress(
        self,
        *,
        job_id: str,
        completed_units: int,
        total_units: int,
        persist: bool = True,
    ) -> float:
        """Describe the monotonic-progress contract used by the UI.

        Args:
            job_id: Stable job identifier being updated.
            completed_units: Number of completed units reported so far.
            total_units: Total number of expected progress units.

        Returns:
            float: Monotonic progress value suitable for UI smoothing.

        The return value never moves backward relative to the last accepted
        value for the same job.
        """
        total = max(int(total_units), 0)
        completed = max(min(int(completed_units), total), 0)
        if total == 0:
            normalized = 0.0
        else:
            normalized = completed / total
        normalized = max(0.0, min(normalized, 1.0))

        # D7 leaf-lock: _last_progress_by_job R-M-W — no state_jobs call inside.
        with self._lock:
            previous = self._last_progress_by_job.get(job_id)
            if previous is not None and normalized < previous:
                normalized = previous

            normalized = round(normalized, 2)
            if persist:
                self._last_progress_by_job[job_id] = normalized
        return normalized

    def _build_progress_payload(
        self,
        *,
        job_id: str,
        scope: str,
        parent_job_id: str | None,
        status: str,
        progress: float | None,
        eta_seconds: int | None,
        eta_confidence: str | float | None,
        message: str | None,
        reason_code: str | None,
        waiting_reason: str | None,
        started_at: float | None,
        updated_at: float | None,
        active_render_batch_id: str | None,
        active_render_batch_progress: float | None,
        active_segment_eta_seconds: int | None = None,
        active_segment_id: str | None = None,
        active_segment_progress: float | None = None,
        render_group_count: int | None = None,
        completed_render_groups: int | None = None,
        active_render_group_index: int | None = None,
        total_render_weight: int | None = None,
        completed_render_weight: int | None = None,
        active_render_group_weight: int | None = None,
        grouped_progress: float | None = None,
        source: str | None = None,
        eta_updated_at: float | None = None,
        char_count: int | None = None,
        indeterminate: bool | None = None,
        loading_elapsed_seconds: float | None = None,
        engine_id: str | None = None,
    ) -> dict[str, object]:
        """Thin wrapper: build the structural payload shell then apply enrich().

        The §4A math (terminal clearing, progress rounding, ETA assembly,
        confidence sampling, grouped clamp) now lives in ``enrich()``.
        This method is kept callable for backward compatibility with callers
        such as ``tests/orchestration/test_progress_logic.py``.

        Args:
            job_id: Stable job identifier being updated.
            scope: Normalized event scope.
            parent_job_id: Optional parent task/job identifier.
            status: Canonical live job status.
            progress: Optional normalized progress value.
            eta_seconds: Optional remaining seconds estimate.
            eta_confidence: Optional ETA confidence hint.
            message: Optional user-facing status message.
            reason_code: Optional machine-readable reason for the state.
            waiting_reason: Optional queue wait explanation.
            started_at: Optional run start timestamp.
            updated_at: Optional event timestamp.
            active_render_batch_id: Optional active grouped-render identifier.
            active_render_batch_progress: Optional active batch progress.

        Returns:
            dict[str, object]: Broadcast-ready progress payload.
        """
        now = float(updated_at if updated_at is not None else self.wall_clock())

        payload: dict[str, object] = {
            "type": "studio_job_event",
            "job_id": str(job_id),
            "scope": scope,
            "status": status,
            "updated_at": now,
            "source": source or _resolve_source("app.orchestration.progress.service.ProgressService.publish"),
        }
        if parent_job_id is not None:
            payload["parent_job_id"] = parent_job_id
        if progress is not None:
            payload["progress"] = progress
        if eta_seconds is not None:
            payload["eta_seconds"] = eta_seconds
        if eta_confidence is not None:
            payload["eta_confidence"] = eta_confidence
        if eta_updated_at is not None:
            payload["eta_updated_at"] = eta_updated_at
        if message is not None:
            payload["message"] = message
        if reason_code is None:
            reason_code = waiting_reason
        if reason_code is not None:
            payload["reason_code"] = reason_code
        if started_at is not None:
            payload["started_at"] = started_at
        if active_render_batch_id is not None:
            payload["active_render_batch_id"] = active_render_batch_id
        if active_render_batch_progress is not None:
            payload["active_render_batch_progress"] = round(max(0.0, min(float(active_render_batch_progress), 1.0)), 2)
        if active_segment_id is not None:
            payload["active_segment_id"] = active_segment_id
            if active_segment_progress is not None:
                payload["active_segment_progress"] = round(max(0.0, min(float(active_segment_progress), 1.0)), 2)
            if active_segment_eta_seconds is not None:
                payload["active_segment_eta_seconds"] = max(0, int(active_segment_eta_seconds))
        if render_group_count is not None:
            payload["render_group_count"] = int(render_group_count)
        if completed_render_groups is not None:
            payload["completed_render_groups"] = int(completed_render_groups)
        if active_render_group_index is not None:
            payload["active_render_group_index"] = int(active_render_group_index)
        if total_render_weight is not None:
            payload["total_render_weight"] = int(total_render_weight)
        if completed_render_weight is not None:
            payload["completed_render_weight"] = int(completed_render_weight)
        if active_render_group_weight is not None:
            payload["active_render_group_weight"] = int(active_render_group_weight)
        if grouped_progress is not None:
            payload["grouped_progress"] = float(grouped_progress)
        if char_count is not None:
            payload["char_count"] = int(char_count)
        if indeterminate is not None:
            payload["indeterminate"] = bool(indeterminate)
        if engine_id is not None:
            payload["engine_id"] = engine_id
        if loading_elapsed_seconds is not None:
            payload["loading_elapsed_seconds"] = round(float(loading_elapsed_seconds), 1)

        # Delegate §4A math to enrich()
        return self.enrich(job_id, payload)


def create_progress_service() -> ProgressService:
    """Create the progress-service shell with helper dependency wiring.

    Returns:
        ProgressService: Progress-service shell ready for future orchestration.
    """
    return ProgressService(
        reconcile_fn=reconcile_work_item,
        eta_fn=estimate_eta_seconds,
        broadcaster=broadcast_progress,
    )


# ---------------------------------------------------------------------------
# Singleton accessor / installer
# ---------------------------------------------------------------------------
# NO import-time construction — the instance is created only on first call to
# get_progress_service() (lazy) or by an explicit set_progress_service() call
# from the boot sequence (boot.py).  Tests that construct their own local
# ProgressService(...) instances are unaffected and do NOT route through here.

_progress_service_instance: ProgressService | None = None
_progress_service_lock = threading.Lock()


def get_progress_service() -> ProgressService:
    """Return the boot-installed singleton, lazily creating one if absent.

    The lazy path uses the same ``create_progress_service()`` factory so that
    non-boot contexts (CLI tools, isolated tests) get a working instance without
    needing to call ``boot_studio()``.

    Returns:
        ProgressService: The shared progress-service singleton.
    """
    global _progress_service_instance  # noqa: PLW0603
    if _progress_service_instance is None:
        with _progress_service_lock:
            if _progress_service_instance is None:
                _progress_service_instance = create_progress_service()
    return _progress_service_instance


def set_progress_service(instance: ProgressService) -> None:
    """Install *instance* as the singleton (boot sequence + tests).

    Idempotent when called with the same instance.  Calling with a new instance
    replaces the previous one — use ``reset_progress_service()`` between tests.

    Args:
        instance: The :class:`ProgressService` instance to install.
    """
    global _progress_service_instance  # noqa: PLW0603
    with _progress_service_lock:
        _progress_service_instance = instance


def reset_progress_service() -> None:
    """Clear the singleton (test teardown / boot re-entry).

    After this call ``get_progress_service()`` will lazily create a fresh
    instance on next access.
    """
    global _progress_service_instance  # noqa: PLW0603
    with _progress_service_lock:
        _progress_service_instance = None
