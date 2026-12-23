"""#509: cancel all (and clearing the queue) never leaves a chapter marked
processing.

The orchestrator and its publish path run for real; the task is a stand-in
for a chapter render that is running when the user cancels.
"""
from __future__ import annotations

import time
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.api.web import app
from app.db.chapters import create_chapter, get_chapter, update_chapter
from app.db.models import Job
from app.db.projects import create_project
from app.db.queue import update_queue_item, upsert_queue_row
from app.db.state import put_job
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.tasks.base import StudioTask, TaskContext

client = TestClient(app)


class RunningChapterRender(StudioTask):
    def __init__(self, job_id, project_id, chapter_id):
        self.job_id, self.project_id, self.chapter_id = job_id, project_id, chapter_id
        self.resource_claim = None
        self.cancelled = False

    def describe(self):
        return TaskContext(
            task_id=self.job_id, task_type="synthesis", project_id=self.project_id,
            chapter_id=self.chapter_id, payload={"engine_id": "xtts"},
        )

    def on_cancel(self):
        self.cancelled = True


def _running_chapter(name):
    pid = create_project(name)
    cid = create_chapter(pid, "C", text_content="A line.")
    job_id = f"job-{name}"
    put_job(Job(id=job_id, engine="xtts", status="running", created_at=time.time(),
                project_id=pid, chapter_id=cid, started_at=time.time()))
    upsert_queue_row(job_id, project_id=pid, chapter_id=cid, status="running", engine="xtts")
    update_queue_item(job_id, "running")
    assert get_chapter(cid)["audio_status"] == "processing"
    return pid, cid, job_id


def test_cancel_all_takes_a_running_chapter_out_of_processing():
    """R1: the cancelled terminal reached the queue row, but update_queue_item
    had no branch for 'cancelled', so the chapter stayed 'processing'."""
    pid, cid, job_id = _running_chapter("cancel-all")
    orchestrator = TaskOrchestrator(progress_service=MagicMock(), voice_bridge=MagicMock())
    task = RunningChapterRender(job_id, pid, cid)
    orchestrator._active[job_id] = task

    with patch("app.api.routers.generation_queue.create_orchestrator", return_value=orchestrator):
        assert client.post("/api/generation/cancel-all").status_code == 200

    assert task.cancelled
    assert get_chapter(cid)["audio_status"] != "processing"


def test_job_ending_after_its_row_was_cleared_still_resets_the_chapter():
    """R1: with the row gone, force_chapter_id was passed but never used."""
    from app.db.core import get_connection

    _pid, cid, job_id = _running_chapter("row-gone")
    # The row goes (cancel all clears it); the chapter still says processing.
    with get_connection() as conn:
        conn.execute("DELETE FROM processing_queue WHERE id = ?", (job_id,))
        conn.commit()
    assert get_chapter(cid)["audio_status"] == "processing"

    update_queue_item(job_id, "cancelled", force_chapter_id=cid)

    assert get_chapter(cid)["audio_status"] == "unprocessed"


def test_clearing_the_queue_cancels_its_active_jobs_first():
    """R1: DELETE /api/processing_queue deleted the rows and left the jobs
    running, so nothing ended their chapters' 'processing' state."""
    pid, cid, job_id = _running_chapter("clear-queue")
    orchestrator = MagicMock()

    with patch("app.orchestration.scheduler.orchestrator.create_orchestrator", return_value=orchestrator):
        assert client.delete("/api/processing_queue").status_code == 200

    orchestrator.cancel.assert_any_call(job_id)


def test_cancel_does_not_touch_a_chapter_that_is_not_processing():
    """Control: a finished chapter stays done when an old job reports cancelled."""
    _pid, cid, job_id = _running_chapter("done-stays")
    update_chapter(cid, audio_status="done", audio_file_path="chapter.wav")

    update_queue_item(job_id, "cancelled")

    assert get_chapter(cid)["audio_status"] == "done"
