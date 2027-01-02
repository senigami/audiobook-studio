"""Scheduler recovery helpers.

Loads incomplete tasks from the database on startup so the orchestrator can
re-queue work that was interrupted by a crash or restart.

Recovery contract
-----------------
The orchestrator's ``recover()`` method is responsible for calling Phase 4
reconciliation on each recovered context before re-queuing.  This module
only discovers interrupted jobs — it does not decide what to re-render.

The intended recovery flow is:
1. This module discovers interrupted ``running``, ``queued``, ``waiting_for_resources``, ``waiting`` jobs.
2. The orchestrator calls ``reconcile_work_item()`` for each batch in scope.
3. Already-valid artifacts are reused (not re-rendered).
4. Only unresolved work items are re-queued.
5. Recovery-specific progress transitions are published.
"""

from __future__ import annotations

import logging

from app.orchestration.tasks.base import TaskContext

logger = logging.getLogger(__name__)

# Job statuses that indicate interrupted work to be recovered.
# Order matters: the per-chapter dedup below keeps the first row seen for a
# chapter, so this must iterate most-active-first (running, then queued, then
# waiting_for_resources, then waiting) deterministically. A set() would not guarantee that ordering
# across process restarts (Python randomizes string hashing by default).
_RECOVERABLE_STATUSES = ("running", "queued", "waiting_for_resources", "waiting")


def load_recoverable_task_contexts() -> list[TaskContext]:
    """Load recoverable task contexts from the database on startup.

    Scans the job queue for tasks in ``running``, ``queued``, ``waiting_for_resources``, or
    ``waiting`` states and returns minimal ``TaskContext`` objects so the orchestrator can
    reconcile and resume them.

    .. note::

       This function discovers interrupted jobs only.  It does **not** call
       reconciliation or decide what to re-render.  That responsibility
       belongs to ``TaskOrchestrator.recover()``, which must call
       ``reconcile_work_item()`` for each batch before dispatching work.

    Returns:
        list[TaskContext]: Contexts for recoverable tasks.  Empty list when
        there are no dangling jobs or the database is unavailable.
    """

    from app.db.queue import list_jobs_by_status  # noqa: PLC0415

    contexts: list[TaskContext] = []
    _seen_chapters: set[str] = set()

    for status in _RECOVERABLE_STATUSES:
        try:
            jobs = list_jobs_by_status(status=status) or []
        except Exception as exc:
            logger.warning(
                "Could not load %s jobs for recovery: %s", status, exc
            )
            continue

        for job in jobs:
            if not isinstance(job, dict):
                continue

            job_id = job.get("id") or job.get("job_id")
            task_type = job.get("type") or job.get("task_type", "synthesis")
            # The queue row stores no task type. A project-level row with no
            # chapter is the book assembly; every synthesis row has a chapter.
            if task_type == "synthesis" and job.get("project_id") and not job.get("chapter_id"):
                task_type = "assembly"

            if not job_id:
                continue

            # One recovery per chapter: recovery submits directly (bypassing
            # add_to_queue's chapter-uniqueness guard), so dedupe stale rows
            # for the same chapter here. Statuses iterate most-active-first,
            # so the most relevant row wins.
            chapter_id = job.get("chapter_id")
            if chapter_id:
                if chapter_id in _seen_chapters:
                    continue
                _seen_chapters.add(chapter_id)

            # The orchestrator gates on these as fields, never via payload:
            # dropping them here makes a recovered chapter render unresumable.
            ctx = TaskContext(
                task_id=str(job_id),
                task_type=str(task_type),
                project_id=job.get("project_id"),
                chapter_id=chapter_id,
                payload={
                    **job,
                    "_recovered": True,
                    "_recovered_from_status": status,
                },
            )
            contexts.append(ctx)

    if contexts:
        logger.info("Recovered %d task(s) from previous session.", len(contexts))

    return contexts


# The held-jobs record: a top-level entry in state.json, so interrupted jobs
# that wait for a resume-or-discard answer survive another restart.
_HELD_KEY = "held_recovery"
_HELD_VERSION = 1


def load_held_record() -> list[TaskContext]:
    """The interrupted jobs an earlier run left unanswered.

    An unreadable record, or an unreadable entry in it, is logged and left out.
    """
    from app.db.state import load_state  # noqa: PLC0415

    try:
        record = load_state().get(_HELD_KEY)
        if record is None:
            return []
        if not isinstance(record, dict) or record.get("version") != _HELD_VERSION or not isinstance(record.get("jobs"), list):
            logger.warning("The held-jobs record is not version %d data; ignoring it.", _HELD_VERSION)
            return []
        contexts: list[TaskContext] = []
        for entry in record["jobs"]:
            if not (
                isinstance(entry, dict)
                and isinstance(entry.get("task_id"), str) and entry["task_id"]
                and isinstance(entry.get("task_type"), str)
                and isinstance(entry.get("payload"), dict)
                and all(isinstance(entry.get(key), (str, type(None))) for key in ("project_id", "chapter_id"))
            ):
                logger.warning("Skipping an unreadable entry in the held-jobs record.")
                continue
            contexts.append(TaskContext(**{key: entry.get(key) for key in (
                "task_id", "task_type", "project_id", "chapter_id", "payload")}))
        return contexts
    except Exception:
        logger.warning("Could not read the held-jobs record; ignoring it.", exc_info=True)
        return []


def save_held_record(contexts: list) -> None:
    """Replace the held-jobs record. An empty list removes it."""
    from app.db.state import _STATE_LOCK, load_state, save_state  # noqa: PLC0415

    with _STATE_LOCK:
        state = load_state()
        if contexts:
            state[_HELD_KEY] = {"version": _HELD_VERSION, "jobs": [
                {"task_id": c.task_id, "task_type": c.task_type, "project_id": c.project_id,
                 "chapter_id": c.chapter_id, "payload": c.payload}
                for c in contexts
            ]}
        elif state.pop(_HELD_KEY, None) is None:
            return
        save_state(state)


def forget_held_jobs(job_ids: list[str]) -> None:
    """Drop answered jobs from the held-jobs record. A failure is logged, never raised."""
    from app.db.state import _STATE_LOCK  # noqa: PLC0415

    try:
        with _STATE_LOCK:
            save_held_record([c for c in load_held_record() if c.task_id not in job_ids])
    except Exception:
        logger.warning("Could not update the held-jobs record.", exc_info=True)


def drop_held_without_chapter(contexts: list) -> list:
    """Leave out, and forget, held jobs whose chapter has been deleted.

    A chapter that cannot be read right now is kept.
    """
    from app.db.chapters import get_chapter  # noqa: PLC0415

    kept, gone = [], []
    for context in contexts:
        try:
            missing = bool(context.chapter_id) and get_chapter(context.chapter_id) is None
        except Exception:
            logger.warning("Could not look up the chapter of held job %s", context.task_id, exc_info=True)
            missing = False
        (gone if missing else kept).append(context)
    if gone:
        for context in gone:
            logger.info("Recovery: dropping held job %s: chapter %s no longer exists.", context.task_id, context.chapter_id)
        forget_held_jobs([c.task_id for c in gone])
    return kept


def merge_held_contexts(held: list, interrupted: list) -> list[TaskContext]:
    """Earlier held jobs plus newly interrupted ones: one per chapter, the newest wins."""
    merged = {c.chapter_id or c.task_id: c for c in [*held, *interrupted]}
    return list(merged.values())


def derive_output_path(context: TaskContext) -> str:
    """Chapter WAV path for a recovered row, which stores none.

    Mirrors the name the enqueue route gives a chapter render (``chapter.wav``,
    ``chapter_<n>.wav`` for a split part). Empty when the row has no chapter or
    project to derive it from, so validation still fails plainly.
    """
    from pathlib import Path  # noqa: PLC0415

    payload = context.payload or {}
    project_id = context.project_id or payload.get("project_id")
    if not context.chapter_id or not project_id:
        return ""
    from app.core.config import get_chapter_dir  # noqa: PLC0415

    from app.utils.chapter_files import chapter_wav_filename  # noqa: PLC0415

    name = chapter_wav_filename(payload.get("split_part"))
    return str(Path(get_chapter_dir(project_id, context.chapter_id)) / name)


def write_queue_terminal(job_id: str, status: str, message: str | None = None) -> None:
    """Record a terminal status on a queue row that has no live job object."""
    from app.db.queue import update_queue_item  # noqa: PLC0415

    update_queue_item(job_id, status, error=message, chapter_scoped=False)


def describe_held_context(context: TaskContext) -> dict:
    """What the resume-or-discard prompt shows for one interrupted job.

    Progress is the chapter's finished share from its line records, the same
    figure a resume would start from; a file on disk is never counted.
    """
    payload = context.payload or {}
    title = payload.get("custom_title") or ""
    percent = None
    if context.chapter_id:
        try:
            from app.db import get_connection  # noqa: PLC0415
            from app.db.chapters import get_chapter  # noqa: PLC0415
            from app.domain.chapters.summary import get_chapter_summary  # noqa: PLC0415

            chapter = get_chapter(context.chapter_id)
            if chapter and not title:
                title = chapter.get("title") or ""
            with get_connection() as conn:
                percent = round(get_chapter_summary(conn, context.chapter_id).percent_complete)
        except Exception:
            logger.warning("Could not read progress for interrupted job %s", context.task_id, exc_info=True)
    return {
        "id": context.task_id,
        "kind": context.task_type,
        "title": title or "Untitled job",
        "project_id": context.project_id,
        "chapter_id": context.chapter_id,
        "interrupted_status": payload.get("_recovered_from_status"),
        "percent_complete": percent,
    }
