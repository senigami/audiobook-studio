"""A cancelled queue row says where the render stopped (#503).

The counts come from segment rows' audio_status, never from files on disk.
"""
import importlib
import os

import pytest

from app.db.core import get_connection, init_db


@pytest.fixture
def db(tmp_path):
    os.environ["DB_PATH"] = str(tmp_path / "q.db")
    os.environ["STUDIO_DB_PATH"] = str(tmp_path / "studio.db")
    import app.db.core
    importlib.reload(app.db.core)
    init_db()
    yield


def _chapter_with_segments(statuses):
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    pid = create_project("P")
    cid = create_chapter(pid, "C")
    with get_connection() as conn:
        for i, st in enumerate(statuses):
            conn.execute(
                "INSERT INTO chapter_segments (id, chapter_id, segment_order, text_content, audio_status, audio_file_path)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (f"{cid}-s{i}", cid, i, f"line {i}", st, f"seg{i}.wav" if st == "done" else None),
            )
        conn.commit()
    return pid, cid


def _row(job_id):
    from app.db.queue import get_queue
    return next(r for r in get_queue() if r["id"] == job_id)


def test_cancelled_row_reports_rendered_segments_of_total(db):
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"] * 12 + ["processing"] + ["unprocessed"] * 27)
    upsert_queue_row("job-a", pid, cid, status="running")
    update_queue_item("job-a", "cancelled")
    row = _row("job-a")
    assert row["cancelled_segments_done"] == 12
    assert row["cancelled_segments_total"] == 40


def test_counts_ignore_files_on_disk(db):
    """No segment file exists on disk here; the row metadata alone decides."""
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done", "done", "unprocessed"])
    upsert_queue_row("job-a", pid, cid, status="running")
    update_queue_item("job-a", "cancelled")
    assert _row("job-a")["cancelled_segments_done"] == 2


def test_segment_scoped_job_counts_only_its_segments(db):
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done", "done", "done", "unprocessed", "unprocessed"])
    upsert_queue_row("job-a", pid, cid, status="running", segment_ids=[f"{cid}-s2", f"{cid}-s3", f"{cid}-s4"])
    update_queue_item("job-a", "cancelled")
    row = _row("job-a")
    assert (row["cancelled_segments_done"], row["cancelled_segments_total"]) == (1, 3)


def test_done_and_failed_rows_get_no_stop_point(db):
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done", "unprocessed"])
    upsert_queue_row("job-a", pid, cid, status="running")
    update_queue_item("job-a", "failed", error="boom")
    assert "cancelled_segments_done" not in _row("job-a")


def test_an_older_cancelled_job_gets_no_stop_point_once_a_newer_job_exists(db):
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done", "unprocessed"])
    upsert_queue_row("job-old", pid, cid, status="running")
    update_queue_item("job-old", "cancelled")
    with get_connection() as conn:
        conn.execute("UPDATE processing_queue SET created_at = created_at - 100 WHERE id = 'job-old'")
        conn.commit()
    upsert_queue_row("job-new", pid, cid, status="running")
    update_queue_item("job-new", "done")
    assert "cancelled_segments_done" not in _row("job-old")


def test_chapter_without_segments_gets_no_stop_point(db):
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments([])
    upsert_queue_row("job-a", pid, cid, status="running")
    update_queue_item("job-a", "cancelled")
    assert "cancelled_segments_total" not in _row("job-a")
