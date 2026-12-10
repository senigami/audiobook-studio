"""Unit tests for app.db.queue.list_jobs_by_status (B18 fix)."""

from __future__ import annotations

from app.db.queue import list_jobs_by_status, upsert_queue_row
from app.db.projects import create_project
from app.db.chapters import create_chapter


def test_list_jobs_by_status_returns_matching_rows(db_conn):
    """list_jobs_by_status returns rows that match the requested status."""
    pid = create_project("P-list-status")
    cid = create_chapter(pid, "C-list-status")

    upsert_queue_row("job-running-1", project_id=pid, chapter_id=cid, status="running")
    upsert_queue_row("job-queued-1", project_id=pid, chapter_id=cid, status="queued")

    running = list_jobs_by_status("running")
    assert any(r["id"] == "job-running-1" for r in running)
    assert not any(r["id"] == "job-queued-1" for r in running)
