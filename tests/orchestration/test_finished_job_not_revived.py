"""#249 hardening: a late forced frame cannot put a finished job back to running.

In-dispatch telemetry is published with ``force``, and ``force`` used to
bypass every terminal guard, so one late forced ``running`` frame moved a
finished job, its queue row and its chapter row back to running, where they
stayed until a restart re-ran the job. One real source is a registry-handler
render that writes ``done`` while its log listener (which accepts every line
without a task id) is still registered. Whether this is what the owner saw in
#249 is not confirmed: chapter fan-out renders register no parent listener.

Mock boundary (R2): only the websocket broadcaster and the voice bridge are
fakes; the real ProgressService, orchestrator ``_publish``, ``update_job`` and
SQLite queue/chapter sync run against the isolated test database.
"""
from __future__ import annotations

import time
from unittest.mock import MagicMock

import pytest

from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.queue import add_to_queue
from app.db.state import Job, clear_all_jobs, get_jobs, put_job, update_job
from app.orchestration.progress.service import (
    ProgressService,
    estimate_eta_seconds,
    reconcile_work_item,
)
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.tasks.base import TaskContext


def _statuses(obj) -> set[str]:
    found: set[str] = set()
    if isinstance(obj, dict):
        for key, value in obj.items():
            if key == "status" and isinstance(value, str):
                found.add(value)
            else:
                found |= _statuses(value)
    elif isinstance(obj, list):
        for item in obj:
            found |= _statuses(item)
    return found


def _rows(job_id: str, chapter_id: str) -> tuple[str, str]:
    with get_connection() as conn:
        cur = conn.cursor()
        cur.execute("SELECT status FROM processing_queue WHERE id = ?", (job_id,))
        queue_status = cur.fetchone()["status"]
        cur.execute("SELECT audio_status FROM chapters WHERE id = ?", (chapter_id,))
        chapter_status = cur.fetchone()["audio_status"]
    return queue_status, chapter_status


@pytest.fixture
def finished_chapter():
    """A chapter job left the way stitch_fn leaves it: job, queue row and chapter done."""
    clear_all_jobs()
    pid = create_project("P-249")
    cid = create_chapter(pid, "C-249", text_content="One. Two.")
    job_id = add_to_queue(pid, cid)
    started = time.time() - 30
    put_job(Job(
        id=job_id, engine="xtts", status="running", created_at=started, started_at=started,
        project_id=pid, chapter_id=cid, chapter_file="c.txt", progress=0.6,
    ))
    update_job(job_id, status="done", finished_at=time.time(), progress=1.0, output_wav="c.wav")

    frames: list[dict] = []
    service = ProgressService(
        reconcile_fn=reconcile_work_item, eta_fn=estimate_eta_seconds,
        broadcaster=lambda *, payload, channel="jobs": frames.append(payload),
    )
    orchestrator = TaskOrchestrator(progress_service=service, voice_bridge=MagicMock())
    context = TaskContext(
        task_id=job_id, task_type="synthesis", project_id=pid, chapter_id=cid,
        payload={"engine_id": "xtts"},
    )
    # The terminal frame the orchestrator publishes once dispatch returns.
    orchestrator._publish(context=context, status="completed", progress=1.0, force=True)
    assert _rows(job_id, cid) == ("done", "done")
    return orchestrator, context, frames, started


def test_late_forced_running_frame_keeps_job_queue_row_and_chapter_done(finished_chapter):
    """R1 revert-check: before the fix all three flip to running/processing."""
    orchestrator, context, frames, started = finished_chapter
    baseline = len(frames)

    # The listener's LOADING_MODEL frame for a line that belonged to another chapter.
    orchestrator._publish(
        context=context, status="running", progress=0.0, started_at=started,
        reason_code="LOADING_MODEL", indeterminate=True, force=True,
    )

    assert get_jobs()[context.task_id].status == "done"
    assert _rows(context.task_id, context.chapter_id) == ("done", "done")
    assert not (_statuses(frames[baseline:]) - {"done", "completed"})


def test_forced_preparing_frame_on_started_job_is_not_a_reset(finished_chapter):
    """_publish turns ``preparing`` into ``running`` once a job has started, so
    the dispatch-start LOADING_MODEL frame is the same late revival."""
    orchestrator, context, frames, _started = finished_chapter
    baseline = len(frames)

    orchestrator._publish(
        context=context, status="preparing", progress=0.0, reason_code="LOADING_MODEL",
        indeterminate=True, force=True, clear_eta=True,
    )

    assert get_jobs()[context.task_id].status == "done"
    assert _rows(context.task_id, context.chapter_id) == ("done", "done")
    assert not (_statuses(frames[baseline:]) - {"done", "completed"})


def test_explicit_requeue_still_resets_a_finished_job(finished_chapter):
    """A real rerun publishes ``queued`` first; that reset must keep working."""
    orchestrator, context, _frames, _started = finished_chapter

    orchestrator._publish(context=context, status="queued", reason_code="submitted")

    assert get_jobs()[context.task_id].status == "queued"


def test_forced_running_frame_after_completed_progress_frame_is_not_emitted():
    """The service may last have seen the task's own ``completed`` frame (sent
    before the orchestrator's ``done``); a forced ``running`` must not follow it."""
    frames: list[dict] = []
    service = ProgressService(
        reconcile_fn=reconcile_work_item, eta_fn=estimate_eta_seconds,
        broadcaster=lambda *, payload, channel="jobs": frames.append(payload),
    )
    common = {"job_id": "chap-249b", "chapter_id": "c-249b", "parent_job_id": "p-249b"}
    service.publish(status="running", progress=0.5, **common)
    service.publish(status="completed", progress=1.0, **common)
    baseline = len(frames)

    service.publish(status="running", progress=0.0, reason_code="LOADING_MODEL", force=True, **common)

    assert frames[baseline:] == []
