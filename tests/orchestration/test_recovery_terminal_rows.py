"""#556: every terminal recovery ends with its queue row, its job row and its
progress frame agreeing.

Startup reconciliation cancels interrupted rows and deletes their jobs before
recovery runs. Recovery's terminal frames went straight to the
ProgressService, which latched them (#336) while the rows still said
cancelled or had no job at all, and the latch then refused any frame that
could have corrected them.

Boundaries faked: the reconcile decision, task reconstruction and submit (the
units outside recovery's terminal bookkeeping), and threading.Thread so the
background submit runs inline (R4).
"""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.queue import get_queue, update_queue_item, upsert_queue_row
from app.db.state import get_jobs
from app.orchestration.progress.service import get_progress_service
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.scheduler.recovery import load_recoverable_task_contexts


class _InlineThread:
    def __init__(self, target=None, args=(), kwargs=None, daemon=None, name=None):
        self._target, self._args, self._kwargs = target, args, kwargs or {}

    def start(self):
        self._target(*self._args, **self._kwargs)

    def join(self, *a, **kw):
        pass


def _interrupted_render(job_id):
    """A chapter render cut off by a restart, after startup reconciliation:
    its row is cancelled and it has no job."""
    pid = create_project(f"P-{job_id}")
    cid = create_chapter(pid, f"C-{job_id}", text_content="A line.")
    upsert_queue_row(job_id, project_id=pid, chapter_id=cid, status="running", engine="xtts")
    contexts = [c for c in load_recoverable_task_contexts() if c.task_id == job_id]
    assert contexts
    update_queue_item(job_id, "cancelled", chapter_scoped=False)
    assert job_id not in get_jobs()
    return contexts


def _row(job_id):
    return next(r for r in get_queue() if r["id"] == job_id)


@pytest.fixture
def orchestrator():
    return TaskOrchestrator(progress_service=get_progress_service(), voice_bridge=MagicMock())


def test_reused_recovery_marks_row_and_job_done(orchestrator):
    """R1: the completed frame latched while the row stayed cancelled."""
    contexts = _interrupted_render("rec-reuse")
    with patch.object(TaskOrchestrator, "_reconcile_task", return_value={"decision": "reuse"}):
        orchestrator.recover(contexts=contexts)

    assert _row("rec-reuse")["status"] == "done"
    assert get_jobs()["rec-reuse"].status == "done"


def test_failed_recovery_submission_marks_row_and_job_failed(orchestrator):
    """R1: the failed frame latched while the row stayed cancelled."""
    contexts = _interrupted_render("rec-submit")
    with patch.object(TaskOrchestrator, "_reconcile_task", return_value={"decision": "queue"}), \
         patch.object(TaskOrchestrator, "_reconstruct_task", return_value=MagicMock()), \
         patch.object(TaskOrchestrator, "submit", side_effect=ValueError("engine_id is required")), \
         patch("threading.Thread", _InlineThread):
        orchestrator.recover(contexts=contexts)

    row = _row("rec-submit")
    assert row["status"] == "failed"
    assert row["error"]
    assert get_jobs()["rec-submit"].status == "failed"


def test_unreconstructable_recovery_ends_failed(orchestrator):
    """R1: it was published re-queued and then left there."""
    contexts = _interrupted_render("rec-none")
    with patch.object(TaskOrchestrator, "_reconcile_task", return_value={"decision": "queue"}), \
         patch.object(TaskOrchestrator, "_reconstruct_task", return_value=None):
        orchestrator.recover(contexts=contexts)

    assert _row("rec-none")["status"] == "failed"
    assert get_jobs()["rec-none"].status == "failed"


def test_interrupted_assembly_writes_its_job_row(orchestrator):
    """R1: the queue row was written but the job row was not."""
    pid = create_project("Crash Book 556")
    upsert_queue_row("rec-asm", project_id=pid, status="running", custom_title="Crash Book", engine="audiobook")
    contexts = [c for c in load_recoverable_task_contexts() if c.task_id == "rec-asm"]
    with patch.object(TaskOrchestrator, "submit"):
        orchestrator.recover(contexts=contexts)

    assert _row("rec-asm")["status"] == "failed"
    assert get_jobs()["rec-asm"].status == "failed"
