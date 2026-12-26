"""#336: the first terminal status of a job is final.

Before #336 two latches existed and both let a second terminal through: the
ProgressService emit gate allowed done/failed/cancelled after a terminal, and
the websocket latch (cleared by ``delete_jobs``) added any new terminal. A late
publisher could emit ``failed`` or ``done`` after ``cancelled``, and a late
publish after a delete recreated the deleted job row.

Mock boundary (R2): only the websocket broadcaster and the voice bridge are
fakes. The real ProgressService (installed as the singleton so the websocket
path shares its latch, as in production), the real orchestrator ``_publish``,
``update_job``/``delete_jobs`` and the event builders run against the isolated
test database. Frames are the real contract-shaped envelopes (R3). No sleeps
(R4).
"""
from __future__ import annotations

import time
from unittest.mock import MagicMock

import pytest

from app.api import ws
from app.db.state import Job, clear_all_jobs, delete_jobs, get_jobs, put_job
from app.orchestration.progress import emit_gate
from app.orchestration.progress.service import (
    ProgressService,
    estimate_eta_seconds,
    reconcile_work_item,
    reset_progress_service,
    set_progress_service,
)
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.tasks.base import TaskContext


def _frame_statuses(frames: list[dict], job_id: str) -> list[str]:
    """Statuses of every job-scoped envelope emitted for ``job_id``."""
    out = []
    for frame in frames:
        if frame.get("type") != "studio_event":
            continue
        if (frame.get("ids") or {}).get("jobId") != job_id:
            continue
        status = (frame.get("payload") or {}).get("status")
        if isinstance(status, str):
            out.append(status)
    return out


@pytest.fixture
def svc():
    frames: list[dict] = []
    service = ProgressService(
        reconcile_fn=reconcile_work_item,
        eta_fn=estimate_eta_seconds,
        broadcaster=lambda *, payload, channel="jobs": frames.append(payload),
    )
    set_progress_service(service)
    clear_all_jobs()
    yield service, frames
    clear_all_jobs()
    reset_progress_service()


def _orchestrator(service: ProgressService) -> TaskOrchestrator:
    return TaskOrchestrator(progress_service=service, voice_bridge=MagicMock())


def _context(job_id: str) -> TaskContext:
    return TaskContext(task_id=job_id, task_type="synthesis", payload={"engine_id": "xtts"})


def _running_job(job_id: str) -> None:
    started = time.time() - 5
    put_job(Job(
        id=job_id, engine="xtts", kind="synthesis", status="running",
        created_at=started, started_at=started, progress=0.4, chapter_file="c.txt",
    ))


# --- ProgressService.publish ------------------------------------------------


@pytest.mark.parametrize("late", ["failed", "done", "completed"])
def test_service_drops_a_different_terminal_after_cancelled(svc, late):
    service, frames = svc
    assert service.publish(job_id="j-cancel", status="cancelled", force=True) is not None
    before = len(frames)

    assert service.publish(job_id="j-cancel", status=late, progress=1.0, force=True) is None
    assert len(frames) == before, f"a late {late!r} after cancelled must emit no frame"


def test_service_drops_cancelled_after_done(svc):
    service, frames = svc
    service.publish(job_id="j-done", status="done", progress=1.0, force=True)
    before = len(frames)

    assert service.publish(job_id="j-done", status="cancelled", force=True) is None
    assert len(frames) == before


def test_completed_counts_as_done_for_the_latch(svc):
    """The chapter task's ``completed`` and the orchestrator's ``done`` are one terminal."""
    service, _frames = svc
    service.publish(job_id="j-comp", status="completed", progress=1.0, force=True)
    assert service.terminal_status("j-comp") == "done"
    assert service.blocks_after_terminal("j-comp", "done") is False
    assert service.blocks_after_terminal("j-comp", "failed") is True


def test_requeue_lifts_the_latch(svc):
    service, frames = svc
    service.publish(job_id="j-re", status="cancelled", force=True)

    assert service.publish(job_id="j-re", status="queued", force=True) is not None
    assert service.terminal_status("j-re") is None
    assert service.publish(job_id="j-re", status="failed", message="boom", force=True) is not None
    assert _frame_statuses(frames, "j-re")[-1] == "failed"


def test_latch_is_bounded(svc, monkeypatch):
    service, _frames = svc
    monkeypatch.setattr(emit_gate, "TERMINAL_LATCH_CAP", 3)
    for i in range(5):
        service.publish(job_id=f"cap-{i}", status="done", progress=1.0, force=True)

    assert service.terminal_status("cap-0") is None
    assert service.terminal_status("cap-1") is None
    assert [service.terminal_status(f"cap-{i}") for i in (2, 3, 4)] == ["done", "done", "done"]


# --- websocket path shares the latch -----------------------------------------


def test_ws_path_drops_failed_after_cancelled(svc):
    service, _frames = svc
    assert ws._terminal_latched("j-ws", "running", "cancelled") is False
    assert ws._terminal_latched("j-ws", "cancelled", "failed") is True
    assert ws._terminal_latched("j-ws", "cancelled", "done") is True
    assert service.terminal_status("j-ws") == "cancelled"


def test_ws_path_honours_a_terminal_the_service_published(svc):
    """One latch: a cancel published through ProgressService blocks a late
    ``failed`` row update on the websocket path."""
    service, _frames = svc
    service.publish(job_id="j-shared", status="cancelled", force=True)
    assert ws._terminal_latched("j-shared", "running", "failed") is True
    # The same terminal echoed by the row write still passes.
    assert ws._terminal_latched("j-shared", "running", "cancelled") is False


def test_delete_does_not_clear_the_latch(svc):
    service, _frames = svc
    _running_job("j-del")
    service.publish(job_id="j-del", status="cancelled", force=True)
    delete_jobs(["j-del"])

    assert service.terminal_status("j-del") == "cancelled"


# --- orchestrator _publish -----------------------------------------------------


def test_late_failed_after_cancel_leaves_the_row_cancelled(svc):
    service, frames = svc
    _running_job("j-row")
    orch = _orchestrator(service)
    ctx = _context("j-row")
    orch._publish(context=ctx, status="cancelled", message="Task cancelled.", force=True)
    assert get_jobs()["j-row"].status == "cancelled"
    before = len(frames)

    orch._publish(context=ctx, status="failed", message="late failure", force=True)

    assert get_jobs()["j-row"].status == "cancelled"
    assert len(frames) == before


@pytest.mark.parametrize("late", ["cancelled", "failed", "running"])
def test_late_publish_cannot_recreate_a_deleted_job(svc, late):
    service, frames = svc
    _running_job("j-gone")
    orch = _orchestrator(service)
    ctx = _context("j-gone")
    orch._publish(context=ctx, status="cancelled", message="Task cancelled.", force=True)
    delete_jobs(["j-gone"])
    before = len(frames)

    orch._publish(context=ctx, status=late, message="late", force=True)

    assert "j-gone" not in get_jobs()
    assert len(frames) == before


def test_cancel_racing_a_finished_chapter_settles_the_row_done(svc):
    """The chapter task publishes ``completed`` straight to the service (the
    row stays running until the orchestrator's own terminal). A cancel that
    lands in between must not leave the row running or flip it cancelled: it
    settles on the first terminal, done."""
    service, frames = svc
    _running_job("j-race")
    service.publish(job_id="j-race", status="completed", progress=1.0, force=True)
    assert get_jobs()["j-race"].status == "running"
    orch = _orchestrator(service)
    ctx = _context("j-race")

    orch._publish(context=ctx, status="cancelling", message="Cancellation requested.", force=True)
    orch._publish(context=ctx, status="cancelled", message="Task cancelled.", force=True)

    job = get_jobs()["j-race"]
    assert job.status == "done"
    assert job.progress == 1.0
    assert "cancelled" not in _frame_statuses(frames, "j-race")


def test_cancel_after_the_stitch_wrote_done_keeps_the_row_done(svc, monkeypatch):
    """The stitch step writes ``done`` through ``update_job`` (websocket path,
    which feeds the shared latch). A cancel that lands afterwards must not
    overwrite it: before #336 the forced ``cancelled`` flipped a finished
    chapter to cancelled."""
    from app.db.state import update_job
    from app.db.state_helpers import _JOB_LISTENERS, add_job_listener

    service, frames = svc
    ws_frames: list[dict] = []
    monkeypatch.setattr(ws, "broadcast_studio_event", ws_frames.append)
    add_job_listener(ws.broadcast_job_updated)
    request_cleanup = lambda: _JOB_LISTENERS.remove(ws.broadcast_job_updated)  # noqa: E731
    try:
        _check_stitch_then_cancel(service, frames, ws_frames, update_job)
    finally:
        request_cleanup()


def _check_stitch_then_cancel(service, frames, ws_frames, update_job) -> None:
    _running_job("j-stitch")

    update_job("j-stitch", status="done", progress=1.0, finished_at=time.time())

    orch = _orchestrator(service)
    ctx = _context("j-stitch")
    orch._publish(context=ctx, status="cancelling", message="Cancellation requested.", force=True)
    orch._publish(context=ctx, status="cancelled", message="Task cancelled.", force=True)

    assert get_jobs()["j-stitch"].status == "done"
    assert "cancelled" not in _frame_statuses(frames + ws_frames, "j-stitch")
