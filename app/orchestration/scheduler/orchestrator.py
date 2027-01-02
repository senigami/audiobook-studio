"""Task orchestrator for Studio 2.0.

This is the Studio 2.0 task orchestration layer: a real implementation of
submit(), recover(), and cancel() that uses reconciliation as the source
of truth.

Ownership model
---------------
- The orchestrator owns **job execution lifecycle**: submit, cancel, recover,
  dispatch, and progress publication.
- The watchdog owns **TTS Server process lifecycle**: spawn, heartbeat, restart.
- The VoiceBridge owns **engine routing**: HTTP vs in-process.

These responsibilities must not bleed into each other.

Orchestration boundaries
------------------------
Studio 2.0 jobs are handled here and must not enter the ``app.jobs`` worker
loop. Compatibility adapters are explicit and removable; the orchestrator
must not silently depend on internal background worker or loop behavior.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field, replace
from typing import Optional

from app.engines.bridge import create_voice_bridge
from app.orchestration.failure_message import failure_message
from app.orchestration.progress.service import create_progress_service, get_progress_service
from app.orchestration.tasks.base import StudioTask, TaskContext, TaskResult

from .policies import choose_next_task
from .recovery import (
    derive_output_path, describe_held_context, drop_held_without_chapter, forget_held_jobs, load_held_record,
    load_recoverable_task_contexts, merge_held_contexts, save_held_record, write_queue_terminal,
)
from .resources import forget_waiter, reserve_task_resources, release_task_resources, set_admission_order

from .orchestrator_helpers import OrchestratorHelpersMixin, _claim_to_dict

logger = logging.getLogger(__name__)

# Boundary enforced by tests/orchestration/test_import_boundaries.py: this module must not
# depend on the legacy app.jobs package (worker/core submodules) or app.db.queue directly.
# Upstream callers are app.api.routers.{queue,projects,chapters}; downstream deps are
# StudioTask, the progress service, scheduler resources/recovery/policies, and VoiceBridge.


@dataclass
class _PendingAdmission:
    """A submitted task waiting for (or past) resource admission."""

    task: StudioTask
    context: TaskContext
    claim_dict: dict
    stop_event: threading.Event
    job_seen: bool
    preparing_message: str
    preparing_reason_code: str
    seq: int = 0
    admitted: bool = False
    parked_published: bool = False
    done: threading.Event = field(default_factory=threading.Event)


class TaskOrchestrator(OrchestratorHelpersMixin):
    """Studio 2.0 task orchestrator.

    Handles scheduling, dispatch, reconciliation, recovery, cancellation,
    and progress publication for all Studio 2.0 tasks.

    All progress events flow through the injected ``ProgressService``.
    All synthesis requests flow through the injected ``VoiceBridge``.
    Neither is accessed directly — both are injectable for testing.
    """

    def __init__(self, *, progress_service, voice_bridge):
        self.progress_service = progress_service
        self.voice_bridge = voice_bridge
        # Active task registry: task_id → StudioTask
        self._active: dict[str, StudioTask] = {}
        # Waiting task registry: task_id → (StudioTask, stop_event). Populated
        # BEFORE a task enters the resource-admission wait loop in submit() so
        # cancel() can find and stop it while it is still waiting for a slot
        # (COR-B-2) — before that fix, a task spinning in admission was in
        # neither registry, so a concurrent cancel() returned False and the
        # caller's fallback (a bare `update_job(status="cancelled")`) never
        # actually stopped the task: once a slot freed, submit() admitted and
        # dispatched a full render of the "cancelled" job anyway.
        self._waiting: dict[str, tuple[StudioTask, threading.Event]] = {}
        # Guards both registries above — submit()'s admission loop and
        # cancel() must observe/mutate them atomically (no lock existed on
        # self._active before; this is the first thing that needed one).
        self._registry_lock = threading.Lock()
        # Admission state, guarded by the same lock. The admission thread is
        # started on the first waiter (never at import) and exits when none are left.
        self._pending: dict[str, _PendingAdmission] = {}
        self._pending_seq = 0
        self._admission_thread: Optional[threading.Thread] = None
        self._admission_wake = threading.Event()
        # Interrupted jobs waiting for the person to resume or discard them.
        self._held_recovery: list[TaskContext] = []
        self._held_recovery_lock = threading.Lock()

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def submit(self, task: StudioTask) -> str:
        """Submit a task through the orchestrator.

        Returns once the task is registered as waiting; admission, dispatch and
        the terminal event run on orchestrator threads, never on the caller's
        (``submit_and_wait`` blocks for callers that need the result).

        Submission flow:
        1. Validate the task payload.
        2. Publish ``queued`` event.
        3. Reconcile: call Phase 4 reconciliation per batch in scope.
           - ``can_reuse=True``  → publish skip/reuse event, do not dispatch.
           - ``artifact_state="stale"``  → publish rerender event, dispatch.
           - ``artifact_state="missing"`` → dispatch as new work.
        4. Reserve resources (admission control).
        5. Publish ``preparing → running`` transition.
        6. Dispatch to VoiceBridge.
        7. Publish ``finalizing → completed`` or ``→ failed``.

        Args:
            task: Any ``StudioTask`` subclass.

        Returns:
            str: The task ID used by queue and progress surfaces.

        Raises:
            ValueError: If task validation fails.
            RuntimeError: If resources cannot be reserved.
        """
        # Step 1 — validate
        try:
            task.validate()
        except Exception as exc:
            raise ValueError(f"Task validation failed for {getattr(task, 'task_id', '?')}: {exc}") from exc

        context = task.describe()
        task_id = context.task_id

        # Step 2 — publish queued
        self._publish(
            context=context,
            status="queued",
            message="Task accepted, reconciling batches.",
            reason_code="submitted",
        )
        job_seen = self._job_exists(task_id)

        # Registered before reconcile so a cancel() landing in that window finds
        # the task, stops it and owns the terminal event; reconcile can be slow.
        stop_event = threading.Event()
        with self._registry_lock:
            self._waiting[task_id] = (task, stop_event)

        # Step 3 — reconcile per batch
        try:
            reconcile_result = self._reconcile_task(context)
        except BaseException:
            self._forget_waiting(task_id, stop_event)
            raise
        decision = reconcile_result.get("decision", "queue")

        if stop_event.is_set():
            logger.info("Task %s: cancelled during reconcile; not scheduling it.", task_id)
            return task_id

        if decision == "reuse":
            # All batches are already valid — nothing to render.
            with self._registry_lock:
                cancelled = stop_event.is_set()
            self._forget_waiting(task_id, stop_event)
            if cancelled:
                return task_id
            self._publish(
                context=context,
                status="completed",
                progress=1.0,
                message="All artifacts are current — no synthesis required.",
                reason_code="artifact_reused",
            )
            logger.info("Task %s: all artifacts valid, skipped dispatch.", task_id)
            return task_id

        # Note: the "preparing" transition is published only once admission
        # succeeds below (issue #228) — a task parked in the admission wait
        # loop stays "queued" the whole time it's waiting for a slot, rather
        # than showing "preparing" for however long it takes to get one.
        if decision == "rerender":
            preparing_message = "Stale artifacts detected — scheduling rerender."
            preparing_reason_code = "artifact_stale"
        else:
            # "queue" — new work
            preparing_message = "Preparing synthesis resources."
            preparing_reason_code = "new_work"

        # Step 4: register as a waiter and hand admission to the admission
        # thread. submit() never holds the caller's thread: a request-pool
        # thread pinned per queued chapter starves the whole API.
        claim_dict = _claim_to_dict(getattr(task, "resource_claim", None))
        claim_dict["task_id"] = task_id  # needed by GpuAdmissionGate

        pending = _PendingAdmission(
            task=task,
            context=context,
            claim_dict=claim_dict,
            stop_event=stop_event,
            job_seen=job_seen,
            preparing_message=preparing_message,
            preparing_reason_code=preparing_reason_code,
        )
        with self._registry_lock:
            if stop_event.is_set():
                # cancel() took the waiting entry between reconcile and here and owns the terminal event.
                return task_id
            self._pending[task_id] = pending
            self._pending_seq += 1
            pending.seq = self._pending_seq
            self._ensure_admission_thread_locked()
        self._admission_wake.set()
        return task_id

    def _forget_waiting(self, task_id: str, stop_event: threading.Event) -> None:
        with self._registry_lock:
            entry = self._waiting.get(task_id)
            if entry is not None and entry[1] is stop_event:
                del self._waiting[task_id]

    def submit_and_wait(self, task: StudioTask, timeout: Optional[float] = None) -> str:
        """``submit`` then block until the task reaches a terminal state.

        For callers that need the finished render (inline API synthesis) and
        already run on their own worker thread. On ``timeout`` the task is
        cancelled and ``TimeoutError`` is raised.
        """
        task_id = self.submit(task)
        if not self.wait_for_task(task_id, timeout=timeout):
            self.cancel(task_id)
            raise TimeoutError(f"Task {task_id} did not finish within {timeout}s.")
        return task_id

    def wait_for_task(self, task_id: str, timeout: Optional[float] = None) -> bool:
        """Block until ``task_id`` is no longer waiting or running here.

        Returns True when it finished (or was never queued here), False on timeout.
        """
        with self._registry_lock:
            pending = self._pending.get(task_id)
        if pending is None:
            return True
        return pending.done.wait(timeout)

    def unfinished_tasks(self) -> list[StudioTask]:
        """Every submitted task that has not finished, waiting or running."""
        with self._registry_lock:
            return [p.task for p in self._pending.values() if not p.done.is_set()]

    def wait_until_idle(self, timeout: Optional[float] = None) -> bool:
        """Block until every task registered here has finished. False on timeout."""
        with self._registry_lock:
            pending = list(self._pending.values())
        return all(p.done.wait(timeout) for p in pending)

    def resume_parked(self) -> None:
        """Re-submit tasks parked by a pause: wake admission now instead of at its next poll."""
        with self._registry_lock:
            if self._pending:
                self._ensure_admission_thread_locked()
        self._admission_wake.set()

    # ------------------------------------------------------------------
    # Admission (runs on its own thread, never on a request-pool thread)
    # ------------------------------------------------------------------

    def _ensure_admission_thread_locked(self) -> None:
        """Start the admission thread if none is alive. Caller holds the registry lock."""
        thread = self._admission_thread
        if thread is not None and thread.is_alive():
            return
        thread = threading.Thread(target=self._admission_loop, daemon=True, name="task-admission")
        self._admission_thread = thread
        thread.start()

    def _admission_loop(self) -> None:
        """Admit waiting tasks in stored queue order until none are left waiting."""
        while True:
            with self._registry_lock:
                waiters = [p for p in self._pending.values() if not p.admitted]
                if not waiters:
                    self._admission_thread = None
                    return
            try:
                self._admission_pass(waiters)
            except Exception:
                logger.exception("Admission pass failed; retrying on the next poll.")
            with self._registry_lock:
                if not any(not p.admitted for p in self._pending.values()):
                    self._admission_thread = None
                    return
            # Event.wait (not time.sleep) so a cancel, resume or new waiter is
            # observed immediately instead of after the full poll interval.
            self._admission_wake.wait(1.0)
            self._admission_wake.clear()

    def _admission_pass(self, waiters: list["_PendingAdmission"]) -> None:
        order = self._stored_queue_order()
        rank = {tid: i for i, tid in enumerate(order)}
        waiters.sort(key=lambda p: (rank.get(p.context.task_id, len(rank)), p.seq))
        # The semaphores' FIFO ledger honours this order over arrival order, so
        # a reorder moves the task that gets the next free slot.
        set_admission_order([p.context.task_id for p in waiters])

        for pending in waiters:
            try:
                self._admit_one(pending)
            except Exception as exc:
                self._fail_waiter(pending, exc)

    def _fail_waiter(self, pending: "_PendingAdmission", exc: Exception) -> None:
        """End one waiter that raised during admission so it cannot block those behind it."""
        task_id = pending.context.task_id
        logger.exception("Task %s: admission failed.", task_id)
        try:
            release_task_resources(task_id=task_id, resource_claims=pending.claim_dict)
        except Exception:
            logger.exception("Task %s: releasing slots after a failed admission raised.", task_id)
        with self._registry_lock:
            if self._active.get(task_id) is pending.task:
                del self._active[task_id]
        try:
            self._publish(
                context=pending.context,
                status="failed",
                message=failure_message(exc, where=f"Task {task_id}: admission failed"),
                reason_code="admission_error",
                force=True,
            )
        except Exception:
            logger.exception("Task %s: publishing the admission failure raised.", task_id)
        self._drop_waiter(pending)

    def _admit_one(self, pending: "_PendingAdmission") -> None:
        task_id = pending.context.task_id
        if pending.stop_event.is_set() or self._is_task_cancelled_in_db(
            task_id, job_was_seen=pending.job_seen
        ):
            logger.info(
                "Task %s: cancelled while waiting for resource admission — not dispatching.",
                task_id,
            )
            self._drop_waiter(pending)
            return

        reservation = reserve_task_resources(
            task_type=pending.context.task_type,
            resource_claims=pending.claim_dict,
        )
        if reservation.get("admitted", True):
            pending.parked_published = False
            self._activate(pending)
            return

        waiting_reason = reservation.get("waiting_reason", "Resources unavailable.")
        if waiting_reason == "Orchestrator is paused.":
            # Parked, not dropped: resume_parked() wakes this loop again.
            if not pending.parked_published:
                pending.parked_published = True
                self._publish(
                    context=pending.context,
                    status="waiting_for_resources",
                    waiting_reason=waiting_reason,
                )
                logger.warning("Task %s: resource admission failed: %s", task_id, waiting_reason)
            return

        pending.parked_published = False
        logger.info("Task %s waiting for resources: %s", task_id, waiting_reason)

    def _drop_waiter(self, pending: "_PendingAdmission") -> None:
        task_id = pending.context.task_id
        with self._registry_lock:
            entry = self._waiting.get(task_id)
            if entry is not None and entry[1] is pending.stop_event:
                del self._waiting[task_id]
            if self._pending.get(task_id) is pending:
                del self._pending[task_id]
        # A task that never got a slot may still hold a place in the semaphores'
        # FIFO ledger; left there it blocks the next task until it goes stale.
        forget_waiter(task_id)
        pending.done.set()

    def _activate(self, pending: "_PendingAdmission") -> None:
        """Atomic waiting→active handoff, then run the task on its own thread.

        Pop from `_waiting` and insert into `_active` under a SINGLE lock hold,
        re-checking stop_event inside it, so a cancel() landing between the two
        never finds the task in neither registry while it holds a slot.
        """
        task_id = pending.context.task_id
        with self._registry_lock:
            entry = self._waiting.get(task_id)
            if entry is not None and entry[1] is pending.stop_event:
                del self._waiting[task_id]
            admitted = not pending.stop_event.is_set()
            if admitted:
                self._active[task_id] = pending.task
                pending.admitted = True
        if not admitted:
            # Slot reserved but a cancel() landed first: release, never dispatch.
            release_task_resources(task_id=task_id, resource_claims=pending.claim_dict)
            logger.info(
                "Task %s: cancelled at the moment resources were admitted; releasing without dispatch.",
                task_id,
            )
            self._drop_waiter(pending)
            return
        threading.Thread(
            target=self._run_admitted,
            args=(pending,),
            daemon=True,
            name=f"task-run-{task_id}",
        ).start()

    def _run_admitted(self, pending: "_PendingAdmission") -> None:
        try:
            self._dispatch_admitted(
                task=pending.task,
                context=pending.context,
                claim_dict=pending.claim_dict,
                preparing_message=pending.preparing_message,
                preparing_reason_code=pending.preparing_reason_code,
            )
        except Exception:
            logger.exception("Task %s: unexpected failure after admission.", pending.context.task_id)
        finally:
            with self._registry_lock:
                if self._pending.get(pending.context.task_id) is pending:
                    del self._pending[pending.context.task_id]
            pending.done.set()

    def _dispatch_admitted(
        self,
        *,
        task: StudioTask,
        context: TaskContext,
        claim_dict: dict,
        preparing_message: str,
        preparing_reason_code: str,
    ) -> str:
        """Steps 5-7 of submit(): run a task that already holds its resource slot."""
        task_id = context.task_id

        result = TaskResult(status="failed", message="Unknown error")
        owns_terminal = False
        try:
            # Step 5: publish preparing, now that a slot is actually held.
            self._publish(
                context=context,
                status="preparing",
                message=preparing_message,
                reason_code=preparing_reason_code,
            )

            # Step 6: dispatch
            max_attempts = 3
            attempt = 0

            while attempt < max_attempts:
                if not self._owns_active(task_id, task):
                    break
                attempt += 1
                try:
                    result = self._dispatch(task=task, context=context)
                    if result.status == "completed":
                        break

                    # Check if it's a retriable error (e.g. infrastructure failure)
                    if not getattr(result, "retriable", False):
                        break

                    if attempt < max_attempts:
                        if not self._owns_active(task_id, task):
                            break
                        logger.warning(
                            "Task %s: retriable failure (attempt %d/%d): %s. Retrying in 2s...",
                            task_id, attempt, max_attempts, result.message
                        )
                        time.sleep(2.0)
                    else:
                        logger.error(
                            "Task %s: retriable failure exceeded max attempts (%d).",
                            task_id, max_attempts
                        )
                except Exception as exc:
                    result = TaskResult(
                        status="failed",
                        message=failure_message(exc, where=f"Task {task_id}: unexpected dispatch exception"),
                    )
                    break
        finally:
            # Runs for any exit, including a BaseException out of the dispatch
            # loop: a leaked slot or registry entry blocks every later task.
            try:
                release_task_resources(task_id=task_id, resource_claims=claim_dict)
            finally:
                forget_waiter(task_id)
                with self._registry_lock:
                    owns_terminal = self._active.get(task_id) is task
                    if owns_terminal:
                        del self._active[task_id]

        if not owns_terminal:
            # cancel() took the task and already published the terminal state.
            logger.info("Task %s: cancelled while running; cancel() owns the terminal event.", task_id)
            # A later in-dispatch preparing frame can reactivate the row; put it
            # back. update_job is a no-op for a deleted row, so no stub returns.
            if self._job_exists(task_id) and not self._is_task_cancelled_in_db(task_id):
                self._publish(
                    context=context,
                    status="cancelled",
                    message="Task cancelled.",
                    reason_code="cancelled_ok",
                    force=True,
                )
            return task_id

        if result.status == "completed":
            self._publish(
                context=context,
                status="completed",
                progress=1.0,
                message="Task completed successfully.",
                reason_code="synthesis_ok",
                force=True,
            )
            self._emit_chapter_peaks_sidecar(context)
            self._emit_chapter_timing_sidecar(context)
            self._emit_chapter_loudness_sidecar(context)
        elif result.status == "cancelled":
            if not self._job_exists(task_id):
                return task_id
            self._publish(
                context=context,
                status="cancelled",
                message=result.message or "Task cancelled.",
                reason_code="cancelled_ok",
                force=True,
            )
        else:
            reason_code = "synthesis_error_retriable" if getattr(result, "retriable", False) else "synthesis_error"
            self._publish(
                context=context,
                status="failed",
                message=result.message or "Task failed.",
                reason_code=reason_code,
                force=True,
            )

        return task_id

    def _emit_chapter_peaks_sidecar(self, context: TaskContext) -> None:
        """Proactively write the waveform peaks sidecar for a just-finalized chapter.

        Fired at the single engine-agnostic completion point in ``submit()`` so
        it covers BOTH the XTTS remote-synthesis path and the local ``mixed``
        path without branching on engine id (the only discriminators used are
        ``task_type`` and the reconciliation ``scope``). Long chapters (above
        the browser-decode duration cap) can then show the waveform tape
        immediately instead of waiting for lazy first-request generation by the
        ``GET .../assets/peaks`` route (audio-player spec §5.4).

        Scope guard:
        - only chapter synthesis (``task_type == "synthesis"``,
          ``scope == "chapter"``) — never segment re-renders (scope ``"job"``)
          nor the book-level assembly m4b (a different ``task_type``);
        - only the canonical chapter WAV (``output_path`` ending in ``.wav``).

        Best-effort and non-blocking: this must never fail, delay, or regress a
        render. Every failure — a None compute result or any exception — is
        logged and swallowed; the render outcome is already published above.
        """
        try:
            if context.task_type != "synthesis":
                return
            payload = context.payload or {}
            if payload.get("scope") != "chapter":
                return
            output_path = payload.get("output_path")
            if not output_path:
                return
            from pathlib import Path  # noqa: PLC0415
            wav_path = Path(output_path)
            if wav_path.suffix.lower() != ".wav":
                return
            from app.engines.audio_ops import ensure_peaks_sidecar  # noqa: PLC0415
            ensure_peaks_sidecar(wav_path)
        except Exception:
            logger.warning(
                "Peaks sidecar emission failed for task %s (non-fatal).",
                getattr(context, "task_id", "?"),
                exc_info=True,
            )

    def _emit_chapter_loudness_sidecar(self, context: TaskContext) -> None:
        """Measure a just-finalized chapter's loudness and cache it beside the WAV.

        Same scope guard and contract as ``_emit_chapter_peaks_sidecar``:
        chapter synthesis only, the canonical chapter WAV only, and every
        failure is logged and swallowed because the render outcome is already
        published.
        """
        try:
            if context.task_type != "synthesis":
                return
            payload = context.payload or {}
            if payload.get("scope") != "chapter":
                return
            output_path = payload.get("output_path")
            if not output_path:
                return
            from pathlib import Path  # noqa: PLC0415
            wav_path = Path(output_path)
            if wav_path.suffix.lower() != ".wav":
                return
            from app.engines.audio_qa import ensure_loudness_sidecar  # noqa: PLC0415
            ensure_loudness_sidecar(wav_path)
        except Exception:
            logger.warning(
                "Loudness sidecar emission failed for task %s (non-fatal).",
                getattr(context, "task_id", "?"),
                exc_info=True,
            )

    def _emit_chapter_timing_sidecar(self, context: TaskContext) -> None:
        """Proactively write the reader-sync timing sidecar for a just-finalized
        chapter (synced reader).

        Sibling of ``_emit_chapter_peaks_sidecar``, fired at the same single
        engine-agnostic completion point in ``submit()`` so it covers the XTTS
        remote-synthesis path, the local ``mixed`` path, and crash-recovery
        re-submits alike, without branching on engine id.

        The ordered chunk-group list is rebuilt fresh here from the same
        ``get_chapter_segments`` + ``build_chunk_groups`` call every
        finalization path already makes before stitching, keyed by each
        group's leader segment id (the same id used for its on-disk WAV
        filename), so the timing sidecar can never disagree with what was
        actually stitched.

        Scope guard: identical to ``_emit_chapter_peaks_sidecar`` — only
        chapter synthesis (``task_type == "synthesis"``, ``scope ==
        "chapter"``), only the canonical chapter WAV (``output_path`` ending
        in ``.wav``).

        Best-effort and non-blocking: this must never fail, delay, or regress
        a render. Every failure — missing group audio, a
        ``TimingReconciliationError`` drift beyond tolerance, or any other
        exception — is logged and swallowed; the render outcome is already
        published above.
        """
        try:
            if context.task_type != "synthesis":
                return
            payload = context.payload or {}
            if payload.get("scope") != "chapter":
                return
            output_path = payload.get("output_path")
            if not output_path:
                return
            from pathlib import Path  # noqa: PLC0415
            chapter_wav_path = Path(output_path)
            if chapter_wav_path.suffix.lower() != ".wav":
                return

            chapter_id = context.chapter_id
            project_id = context.project_id
            if not chapter_id or not project_id:
                return

            from app.core.config import get_chapter_dir  # noqa: PLC0415
            from app.db.chapters import get_chapter  # noqa: PLC0415
            from app.db.segments import get_chapter_segments  # noqa: PLC0415
            from app.domain.chunk_groups import rows_as_groups, group_wav_path  # noqa: PLC0415
            from app.domain.chapters.timing_generator import (  # noqa: PLC0415
                build_chapter_timing,
                write_timing_sidecar,
            )

            segments = get_chapter_segments(chapter_id)
            voice_profile_id = payload.get("voice_profile_id")
            groups = rows_as_groups(segments, voice_profile_id)

            chapter_dir = get_chapter_dir(project_id, chapter_id)
            ordered_groups = [
                {
                    "group_id": group["segments"][0]["id"],
                    "wav_path": group_wav_path(chapter_dir, group),
                    "segment_ids": [s["id"] for s in group["segments"]],
                }
                for group in groups
            ]

            chapter = get_chapter(chapter_id)
            audio_generated_at = chapter.get("audio_generated_at") if chapter else None
            if audio_generated_at is None:
                return

            timing = build_chapter_timing(
                chapter_id, chapter_wav_path, ordered_groups, audio_generated_at
            )
            if timing is None:
                return

            sidecar_path = chapter_wav_path.with_suffix(".timing.json")
            write_timing_sidecar(sidecar_path, timing)
        except Exception:
            logger.warning(
                "Timing sidecar emission failed for task %s (non-fatal).",
                getattr(context, "task_id", "?"),
                exc_info=True,
            )

    def recover(self, contexts: Optional[list] = None) -> list[str]:
        """Recover interrupted Studio 2.0 jobs after a restart.

        Recovery flow:
        1. Discover interrupted jobs via ``load_recoverable_task_contexts()``
           (or use the pre-snapshotted ``contexts`` list if supplied).
        2. For each recovered context, call Phase 4 reconciliation per batch.
        3. Reuse already-valid artifacts — do NOT re-render them.
        4. Resume only unresolved work.
        5. Publish recovery-specific progress transitions.

        Args:
            contexts: Pre-snapshotted list of ``TaskContext`` objects to recover.
                When *None* (the default), ``load_recoverable_task_contexts()``
                is called internally.  Pass a pre-snapshotted list when the
                caller must capture recoverable contexts *before* reconciliation
                clears the DB rows (startup recovery).

        Returns:
            list[str]: Task IDs of jobs that were recovered and resumed.
        """
        recovered_ids: list[str] = []

        if contexts is None:
            contexts = load_recoverable_task_contexts()
        if not contexts:
            return recovered_ids

        logger.info("Recovery: found %d interrupted task(s).", len(contexts))

        for context in contexts:
            task_id = context.task_id
            prior_status = context.payload.get("_recovered_from_status", "unknown")

            if context.task_type == "assembly":
                self._fail_interrupted_assembly(context)
                recovered_ids.append(task_id)
                continue

            # Resolve has_segment_support capability from engine
            has_segment_support = False
            if context.payload:
                engine_id = context.payload.get("engine_id") or context.payload.get("engine")
                if engine_id:
                    from app.engines.behavior import uses_segment_orchestration, supports_segment_rendering
                    has_segment_support = bool(
                        uses_segment_orchestration(engine_id) or supports_segment_rendering(engine_id)
                    )

            # Publish recovery reset event — allow progress regression because we
            # are explicitly resetting state from a previous run.
            self.progress_service.publish(
                job_id=task_id,
                status="preparing",
                parent_job_id=context.project_id,
                chapter_id=context.chapter_id,
                message=f"Recovering from interrupted {prior_status} state.",
                reason_code="recovery_resumed",
                allow_progress_regression=True,
                force=True,
                has_segment_support=has_segment_support,
            )

            # Reconcile this job's work scope against current artifacts.
            reconcile_result = self._reconcile_task(context)
            decision = reconcile_result.get("decision", "queue")

            if decision == "reuse":
                # All batches are still valid — complete without re-rendering.
                self._settle_recovered_terminal(
                    context,
                    status="completed",
                    message="All artifacts already valid — recovery complete without re-synthesis.",
                    reason_code="recovery_reused",
                )
                logger.info("Recovery: task %s — all artifacts valid, skipped.", task_id)
                recovered_ids.append(task_id)
                continue

            # Unresolved work remains — re-queue with recovery priority.
            # #232 Task 008: pass the real persisted percent so the frontend
            # never sees a bare "queued" with implied 0% on a resume.
            requeue_progress = None
            if context.chapter_id:
                try:
                    from app.db import get_connection  # noqa: PLC0415
                    from app.domain.chapters.summary import get_chapter_summary  # noqa: PLC0415
                    with get_connection() as _conn:
                        requeue_progress = get_chapter_summary(_conn, context.chapter_id).percent_complete / 100.0
                except Exception:
                    logger.warning(
                        "Recovery: task %s — failed to compute persisted progress for re-queue (fail-open).",
                        task_id, exc_info=True,
                    )
                    requeue_progress = None
            self.progress_service.publish(
                job_id=task_id,
                status="queued",
                progress=requeue_progress,
                parent_job_id=context.project_id,
                chapter_id=context.chapter_id,
                message="Unresolved batches re-queued after recovery. Resuming...",
                reason_code="recovery_requeued",
                allow_progress_regression=True,
                force=True,
                has_segment_support=has_segment_support,
            )
            logger.info(
                "Recovery: task %s — decision=%s, re-queued %d unresolved batch(es).",
                task_id,
                decision,
                reconcile_result.get("unresolved_count", 0),
            )

            # Reconstruct and re-submit for execution.
            try:
                task = self._reconstruct_task(context)
                if task:
                    import threading

                    # Run submission in a background thread so recovery doesn't
                    # block boot. An exception raised inside a real thread's
                    # target never propagates to this call stack — Python's
                    # default thread excepthook only prints it to stderr — so
                    # the job would otherwise be silently dropped, stuck
                    # forever in whatever terminal status
                    # `reconcile_queue_status` already wrote it to, with no
                    # trace in the app's own logs or progress stream (issue
                    # #238). Wrap the target so any failure (validation or
                    # otherwise) is logged and published as a proper "failed"
                    # transition instead.
                    def _run_recovery_submission(
                        _task=task, _task_id=task_id, _context=context
                    ) -> None:
                        try:
                            self.submit(_task)
                        except Exception as exc:
                            logger.exception(
                                "Recovery: task %s — submission failed after reconstruction.",
                                _task_id,
                            )
                            try:
                                self._settle_recovered_terminal(
                                    _context,
                                    status="failed",
                                    message=failure_message(exc, where=f"Recovery: task {_task_id} submission failed", generic="Recovery failed."),
                                    reason_code="recovery_submission_failed",
                                )
                            except Exception:
                                logger.exception(
                                    "Recovery: task %s — failed to publish recovery failure event.",
                                    _task_id,
                                )

                    threading.Thread(
                        target=_run_recovery_submission,
                        daemon=True,
                        name=f"recovery-{task_id}"
                    ).start()
                    logger.info("Recovery: task %s — submission triggered in background.", task_id)
                else:
                    logger.warning("Recovery: task %s — could not reconstruct task object; skipping submission.", task_id)
                    # It was just published as re-queued; end it, or the job
                    # and its row stay waiting for work that never runs (#556).
                    self._settle_recovered_terminal(
                        context,
                        status="failed",
                        message="This job could not be resumed after the restart.",
                        reason_code="recovery_submission_failed",
                    )
            except Exception:
                logger.exception("Recovery: task %s — failed to trigger re-submission.", task_id)
                # Never started: say so, instead of leaving it out of the queue unseen.
                try:
                    self._settle_recovered_terminal(
                        context,
                        status="failed",
                        message="This job could not be resumed after the restart.",
                        reason_code="recovery_submission_failed",
                    )
                except Exception:
                    logger.exception("Recovery: task %s — failed to publish recovery failure event.", task_id)

            recovered_ids.append(task_id)

        return recovered_ids

    def hold_recovery(self, contexts: list) -> list[str]:
        """Keep interrupted jobs until the person resumes or discards them.

        An interrupted assembly is never resumed, so it is ended now, exactly
        as ``recover()`` ends it. Returns the ids of the jobs held.
        """
        assemblies = [c for c in contexts if c.task_type == "assembly"]
        if assemblies:
            self.recover(contexts=assemblies)
        # An earlier write may have failed, so the stored jobs are merged back in:
        # the record is never replaced by a list that has lost one.
        stored = [c for c in load_held_record() if c.task_type != "assembly"]
        held = drop_held_without_chapter(
            merge_held_contexts(stored, [c for c in contexts if c.task_type != "assembly"])
        )
        with self._held_recovery_lock:
            self._held_recovery = held
        try:
            save_held_record(held)
        except Exception:
            logger.warning("Recovery: could not store the held jobs; another restart would lose them.", exc_info=True)
        if held:
            logger.info("Recovery: holding %d interrupted task(s) for a resume-or-discard answer.", len(held))
        return [c.task_id for c in held]

    def held_recovery(self) -> list[dict]:
        """The interrupted jobs still waiting for an answer, as the prompt shows them."""
        held = self._forget_deleted_chapters()
        return [describe_held_context(c) for c in held]

    def _forget_deleted_chapters(self) -> list:
        with self._held_recovery_lock:
            held = list(self._held_recovery)
        kept = drop_held_without_chapter(held)
        gone = {c.task_id for c in held} - {c.task_id for c in kept}
        if gone:
            with self._held_recovery_lock:
                self._held_recovery = [c for c in self._held_recovery if c.task_id not in gone]
        return kept

    def _take_held_recovery(self) -> list:
        with self._held_recovery_lock:
            held, self._held_recovery = self._held_recovery, []
        return held

    def resume_held_recovery(self) -> list[str]:
        """Resume the held jobs through ``recover()``, which reuses every artifact that is still valid.

        A held job whose chapter was queued again in the meantime is dropped:
        the new job already covers it.
        """
        self._forget_deleted_chapters()
        held = self._take_held_recovery()
        if not held:
            return []
        from app.db.state import get_jobs  # noqa: PLC0415

        terminal = {"done", "failed", "cancelled", "error"}
        busy_chapters = {
            getattr(job, "chapter_id", None)
            for job in get_jobs().values()
            if getattr(job, "status", None) not in terminal
        }
        resumed: list[str] = []
        submitted: set[str] = set()
        try:
            # One at a time, so a failure says which jobs were already submitted.
            for context in held:
                if context.chapter_id and context.chapter_id in busy_chapters:
                    continue
                resumed += self.recover(contexts=[context])
                submitted.add(context.task_id)
        except Exception:
            # The rest are still unanswered: keep them, here and in the stored record.
            with self._held_recovery_lock:
                self._held_recovery = [c for c in held if c.task_id not in submitted]
            forget_held_jobs(list(submitted))
            raise
        forget_held_jobs([c.task_id for c in held])
        return resumed

    def discard_held_recovery(self) -> list[str]:
        """Drop the held jobs. Their queue rows read cancelled; finished lines and audio are kept."""
        discarded: list[str] = []
        for context in self._take_held_recovery():
            try:
                # Startup reconciliation normally cancelled the row already; this makes sure of it.
                write_queue_terminal(context.task_id, "cancelled")
            except Exception:
                logger.exception("Recovery: task %s: could not write its queue row.", context.task_id)
            discarded.append(context.task_id)
        forget_held_jobs(discarded)
        if discarded:
            logger.info("Recovery: discarded %d interrupted task(s).", len(discarded))
        return discarded

    def _settle_recovered_terminal(
        self, context: TaskContext, *, status: str, message: str, reason_code: str,
    ) -> None:
        """End a recovered job: its queue row, its job row and its frame agree.

        The one path every recovery terminal takes (#556). Startup
        reconciliation has already cancelled the queue row and the job object
        did not survive the restart; publishing to the ProgressService alone
        latched a terminal (#336) that the rows never showed, and the latch
        then refused any later frame that could have corrected them. The
        queue row is written first, then ``_publish`` writes the job row and
        the frame together.
        """
        row_status = "done" if status == "completed" else status
        try:
            # The chapter row is left to the chapter reconcile, which reads
            # the audio on disk; this only settles the queue row.
            write_queue_terminal(context.task_id, row_status, message if row_status != "done" else None)
        except Exception:
            logger.exception("Recovery: task %s — could not write its queue row.", context.task_id)
        self._publish(
            context=context,
            status=status,
            progress=1.0 if status == "completed" else None,
            message=message,
            reason_code=reason_code,
            force=True,
        )

    def _fail_interrupted_assembly(self, context: TaskContext) -> None:
        """End an assembly the restart killed; it is never resumed as a render."""
        from app.orchestration.tasks.assembly import (  # noqa: PLC0415
            INTERRUPTED_MESSAGE,
            cleanup_interrupted_assembly,
        )

        if context.project_id:
            try:
                cleanup_interrupted_assembly(context.project_id)
            except Exception:
                logger.exception("Recovery: task %s — cleanup of interrupted assembly failed.", context.task_id)
        self._settle_recovered_terminal(
            context,
            status="failed",
            message=INTERRUPTED_MESSAGE,
            reason_code="assembly_interrupted",
        )
        logger.info("Recovery: task %s — interrupted assembly failed and cleaned up.", context.task_id)

    def _reconstruct_task(self, context: TaskContext) -> StudioTask | None:
        """Internal helper to reconstruct a StudioTask from a context."""
        task_type = context.task_type

        try:
            if task_type == "api_synthesis":
                from app.orchestration.tasks.api_synthesis import ApiSynthesisTask
                return ApiSynthesisTask.from_task_context(context)
            elif task_type == "synthesis":
                payload = context.payload or {}
                engine_id = payload.get("engine_id") or payload.get("engine") or ""
                from app.engines.behavior import chapter_queue_engine, uses_segment_orchestration
                if context.chapter_id and engine_id and not payload.get("segment_ids"):
                    # A whole-chapter row from before the upgrade may name an
                    # engine that needs the mixed fan-out.
                    engine_id = chapter_queue_engine(engine_id, False)
                    payload = {**payload, "engine_id": engine_id}
                    context = replace(context, payload=payload)
                if context.chapter_id and uses_segment_orchestration(engine_id):
                    chapter_task = self._reconstruct_chapter_task_from_context(context)
                    if chapter_task is not None:
                        return chapter_task
                from app.orchestration.tasks.synthesis import SynthesisTask
                if not payload.get("output_path"):
                    # The queue row stores no output path; without one validate() rejects the rebuild.
                    context = replace(context, payload={**payload, "output_path": derive_output_path(context)})
                return SynthesisTask.from_task_context(context)
            elif task_type == "assembly":
                from app.orchestration.tasks.assembly import AssemblyTask
                return AssemblyTask.from_task_context(context)
            elif task_type == "sample_build":
                from app.orchestration.tasks.sample_build import SampleBuildTask
                return SampleBuildTask.from_task_context(context)
            elif task_type == "sample_test":
                from app.orchestration.tasks.sample_test import SampleTestTask
                return SampleTestTask.from_task_context(context)
            # Add other task types as needed...
        except Exception:
            logger.exception("Failed to reconstruct task of type %s", task_type)

        return None

    def _reconstruct_chapter_task_from_context(self, context: TaskContext) -> StudioTask | None:
        """Reconstruct a ``ChapterSynthesisTask`` from a recovered (bare)
        ``TaskContext`` (W-PAR 008 — the enable-gate's recovery path).

        The recovered payload is a raw ``processing_queue`` row (see
        ``load_recoverable_task_contexts``) — it carries no ``script``, so the
        chapter's chunk-group script is rebuilt fresh from the DB here (the
        same way the live submission path builds it via
        ``build_script_entry_for_group``), never trusted from the stale
        payload. ``needs_render_fn``/``resolve_existing_output_fn`` wire
        ``group_needs_render``/its matching path resolver (INV-8) so only
        the N-K unfinished segments are resubmitted and the K already-valid
        segments still reach the stitch barrier (W-PAR 008 bug fix).

        Returns ``None`` (falling back to the caller's ``SynthesisTask`` path)
        on any resolution failure — fail-safe, never raises.
        """
        payload = context.payload or {}
        chapter_id = context.chapter_id
        project_id = context.project_id or payload.get("project_id")
        engine_id = payload.get("engine_id") or payload.get("engine") or ""
        if not chapter_id or not project_id or not engine_id:
            return None
        if payload.get("segment_ids"):
            # Review fix (W-PAR 008): a segment-scoped render ("generate
            # these specific segments") is NOT a chapter fan-out — recovering
            # it as a ChapterSynthesisTask would re-render every unfinished
            # group in the whole chapter AND stitch/overwrite the chapter WAV
            # (handle_mixed_job's segment_ids path deliberately renders only
            # the target groups and never stitches). Fall back to the
            # sequential SynthesisTask recovery path, which preserves
            # segment_ids semantics via from_task_context.
            return None

        try:
            from app.core.config import get_chapter_dir
            from app.db.chapters import get_chapter
            from app.db.projects import get_project
            from app.db.state import get_settings
            from app.domain.chunk_groups import default_voice_profile
            from app.db.segments import get_chapter_segments
            from app.orchestration.tasks.segment_synthesis import (
                ChapterSynthesisTask,
                make_dispatch_segment_bridge_call,
            )
            from app.domain.chapters.render_output import group_needs_render, group_ready_audio_path

            chapter_row = get_chapter(chapter_id) or {}
            voice_profile_id = default_voice_profile(
                payload.get("voice_profile_id"), chapter_row, get_project(project_id) or {}, get_settings(),
            )
            chapter_dir = get_chapter_dir(project_id, chapter_id)
            segments = get_chapter_segments(chapter_id)

            # A forced whole-chapter render stays forced after a restart
            # (#591): the queue row records the flag (migration 4). A line it
            # already rendered before the restart (done since the row started)
            # is kept; every other line renders again, valid or not.
            force_rerender = bool(payload.get("force_rerender"))
            forced_since = payload.get("started_at")

            def _rendered_by_this_job(group: dict) -> bool:
                if forced_since is None:
                    return False
                return all(
                    segment.get("audio_status") == "done"
                    and (segment.get("audio_generated_at") or 0) >= float(forced_since)
                    for segment in group.get("segments") or []
                )

            def needs_render_fn(group: dict) -> bool:
                if group_needs_render(group, chapter_dir):
                    return True
                return force_rerender and not _rendered_by_this_job(group)

            def resolve_existing_output_fn(group: dict) -> str | None:
                existing = group_ready_audio_path(group, chapter_dir)
                return str(existing) if existing else None

            from pathlib import Path
            from app.utils.chapter_files import chapter_wav_filename
            output_path = str(chapter_dir / chapter_wav_filename(payload.get("split_part")))

            from app.domain.chunk_groups import load_chunk_segments

            chapter_task = ChapterSynthesisTask(
                task_id=context.task_id,
                engine_id=engine_id,
                chapter_id=chapter_id,
                project_id=project_id,
                output_path=output_path,
                script=segments,
                script_loader=lambda: load_chunk_segments(chapter_id),
                voice_profile_id=voice_profile_id,
                max_concurrent_workers=1,
                safe_mode=bool(payload.get("safe_mode", True)),
                needs_render_fn=needs_render_fn,
                resolve_existing_output_fn=resolve_existing_output_fn,
            )

            def stitch_fn(paths: list[str]) -> None:
                self._stitch_recovered_chapter(
                    context=context,
                    chapter_dir=chapter_dir,
                    output_path=Path(output_path),
                    segment_paths=[Path(p) for p in paths],
                )

            chapter_task._stitch_fn = stitch_fn
            chapter_task._bridge_call = make_dispatch_segment_bridge_call(self)
            return chapter_task
        except Exception:
            logger.exception(
                "Recovery: failed to reconstruct ChapterSynthesisTask for chapter %s (task %s).",
                chapter_id, context.task_id,
            )
            return None

    def _stitch_recovered_chapter(self, *, context: TaskContext, chapter_dir, output_path, segment_paths) -> None:
        """Stitch callback for a recovered ``ChapterSynthesisTask`` — mirrors
        the sequential mixed handler's terminal stitch/persist block
        (``handle_mixed_job`` L473-513), scoped to fire exactly once via the
        parent's own INV-2 barrier rather than per-group.
        """
        from app.engines.audio_ops import stitch_segments
        from app.domain.chapters.render_output import persist_chapter_render_output
        from app.db.state import update_job
        from app.domain.chunk_groups import check_stitch_matches_live_rows

        # Same check as the live stitch (#522): never call changed lines current.
        unspoken_ids = (
            check_stitch_matches_live_rows(context.chapter_id, [str(p) for p in segment_paths])
            if context.chapter_id else []
        )
        rc = stitch_segments(chapter_dir, segment_paths, output_path, lambda _line: None, lambda: False)
        if rc != 0 or not output_path.exists():
            # Raise-on-failure contract (review fix, W-PAR 008): the parent
            # task converts this into a failed TaskResult — silently
            # returning here let a recovered chapter finish as "completed"
            # with no stitched chapter WAV on disk.
            logger.warning(
                "Recovery: stitch failed (rc=%s) for chapter %s (task %s).",
                rc, context.chapter_id, context.task_id,
            )
            raise RuntimeError(f"Stitching failed (rc={rc}).")

        if context.chapter_id:
            try:
                from app.db import update_segments_status_bulk
                update_segments_status_bulk(unspoken_ids, context.chapter_id, "done")
            except Exception:
                logger.exception("Recovery: failed to mark segments done for chapter %s.", context.chapter_id)

            persist_chapter_render_output(context.task_id, context.chapter_id, output_path)

        try:
            update_job(context.task_id, status="done", finished_at=time.time(), progress=1.0, output_wav=output_path.name)
        except Exception:
            logger.exception("Recovery: failed to write terminal job status for task %s.", context.task_id)

    def _owns_active(self, task_id: str, task: StudioTask) -> bool:
        """True while this exact task is still registered; cancel() takes it out."""
        with self._registry_lock:
            return self._active.get(task_id) is task

    def _job_exists(self, task_id: str) -> bool:
        try:
            from app.db.state import get_jobs  # noqa: PLC0415
            return task_id in get_jobs()
        except Exception:
            return False

    def _is_task_cancelled_in_db(self, task_id: str, *, job_was_seen: bool = False) -> bool:
        """Defence-in-depth check for the admission wait loop.

        A job that existed after ``queued`` and is now gone was deleted by the
        user, so it counts as cancelled. A job that was never seen stays
        fail-open (a failed ``queued`` publish must not strand real work).
        """
        try:
            from app.db.state import get_jobs  # noqa: PLC0415
            job = get_jobs().get(task_id)
            if job is None:
                return job_was_seen
            return getattr(job, "status", None) == "cancelled"
        except Exception:
            return False

    def cancel(self, task_id: str) -> bool:
        """Cancel a scheduled or running task.

        Cancel flow:
        1. Look up the task — either already dispatched (``_active``) or
           still spinning in ``submit()``'s resource-admission wait loop
           (``_waiting``, COR-B-2). A waiting task is signalled via its
           ``stop_event`` so ``submit()`` stops admitting it instead of
           dispatching once a slot frees.
        2. Publish ``cancelling`` transition.
        3. Call ``task.on_cancel()`` to release task-level resources.
        4. Release scheduler resources (only if resources were actually
           reserved — a still-waiting task never acquired a slot).
        5. Publish ``cancelled`` terminal event.

        Args:
            task_id: Stable task identifier to cancel.

        Returns:
            bool: True if the task was found and cancelled, False if not found.
        """
        task: StudioTask | None = None
        resources_reserved = False
        with self._registry_lock:
            task = self._active.pop(task_id, None)
            if task is not None:
                resources_reserved = True
            else:
                waiting_entry = self._waiting.pop(task_id, None)
                if waiting_entry is not None:
                    task, stop_event = waiting_entry
                    stop_event.set()

        if task is None:
            logger.warning("cancel(%s): task not found in active or waiting registry.", task_id)
            return False

        context = task.describe()

        # Publish cancelling transition.
        self._publish(
            context=context,
            status="cancelling",
            message="Cancellation requested.",
            reason_code="user_cancel",
            force=True,
        )

        # Allow the task to clean up its own resources.
        try:
            task.on_cancel()
        except Exception:
            logger.exception("Task %s: on_cancel() raised an exception.", task_id)

        # Synchronously detach the task's engine-log listener so straggler output
        # from the not-yet-stopped subprocess (progress frames, [SEGMENT_SAVED]
        # re-marks) stops reaching the orchestrator the moment we cancel — before a
        # caller (e.g. the chapter reset route) clears segment state. on_cancel()
        # has already set the task's cancel flag, so the in-dispatch guards also
        # drop any line that races this unregister.
        _listener = getattr(task, "_log_listener", None)
        _wd = getattr(task, "_watchdog", None)
        if _listener is not None and _wd is not None:
            try:
                _wd.unregister_log_listener(_listener)
            except Exception:
                logger.exception("Task %s: failed to unregister log listener on cancel.", task_id)

        # Release any scheduler resources held by this task — only meaningful
        # for a task found in the ACTIVE registry. A task still waiting for
        # resource admission never acquired a slot (submit()'s own admission
        # loop notices stop_event and releases/skips instead), so there is
        # nothing to release here for it.
        # A chapter fan-out keeps its slot until its children return: lines
        # already rendering finish or stop first, and freeing the slot now let
        # the next chapter start while the engine was still busy (#525).
        # _dispatch_admitted's finally releases it once run() returns.
        if resources_reserved and not getattr(task, "is_chapter_fanout", False):
            claim_dict = _claim_to_dict(getattr(task, "resource_claim", None))
            claim_dict["task_id"] = task_id
            release_task_resources(task_id=task_id, resource_claims=claim_dict)

        # Terminal cancellation event.
        self._publish(
            context=context,
            status="cancelled",
            message="Task cancelled.",
            reason_code="cancelled_ok",
            force=True,
        )
        logger.info("Task %s cancelled.", task_id)
        return True


_GLOBAL_ORCHESTRATOR = None
_GLOBAL_ORCHESTRATOR_LOCK = threading.Lock()


def create_orchestrator() -> TaskOrchestrator:
    """Create the TaskOrchestrator with production dependency wiring.

    Returns:
        TaskOrchestrator: Ready for use by API route handlers and boot sequence.
    """
    global _GLOBAL_ORCHESTRATOR
    with _GLOBAL_ORCHESTRATOR_LOCK:
        if _GLOBAL_ORCHESTRATOR is None:
            _GLOBAL_ORCHESTRATOR = TaskOrchestrator(
                progress_service=get_progress_service(),
                voice_bridge=create_voice_bridge(),
            )
        return _GLOBAL_ORCHESTRATOR
