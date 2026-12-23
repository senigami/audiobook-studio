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


def _forced_job(job_id, pid, cid):
    import time as _time
    from app.db.models import Job
    from app.db.state import put_job
    put_job(Job(id=job_id, engine="xtts", status="running", created_at=_time.time(),
                project_id=pid, chapter_id=cid, force_rerender=True))


def test_cancelled_forced_rerender_counts_only_lines_it_rendered(db):
    """#515, R1: a forced re-render cancelled after 3 of 40 lines showed
    "Stopped at 40 of 40", because the 37 lines not yet rendered again were
    still done from the earlier render."""
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"] * 40)
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET audio_generated_at = 100.0 WHERE chapter_id = ?", (cid,))
        conn.commit()
    _forced_job("job-f", pid, cid)
    upsert_queue_row("job-f", pid, cid, status="queued")
    update_queue_item("job-f", "running")
    started = _row("job-f")["started_at"]
    with get_connection() as conn:
        conn.execute(
            "UPDATE chapter_segments SET audio_generated_at = ? WHERE id IN (?, ?, ?)",
            (started + 1, f"{cid}-s0", f"{cid}-s1", f"{cid}-s2"),
        )
        conn.commit()
    update_queue_item("job-f", "cancelled")

    row = _row("job-f")
    assert row["cancelled_segments_done"] == 3
    assert row["cancelled_segments_total"] == 40


def test_cancelled_plain_render_still_counts_lines_kept_from_before(db):
    """Control: a resume keeps finished lines, and they count as rendered."""
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"] * 30 + ["unprocessed"] * 10)
    upsert_queue_row("job-p", pid, cid, status="queued")
    update_queue_item("job-p", "running")
    update_queue_item("job-p", "cancelled")
    assert _row("job-p")["cancelled_segments_done"] == 30


def test_queue_read_does_not_hold_the_db_lock_while_reading_jobs(db):
    """R1: get_queue read the job state inside _db_lock while update_job holds
    the state lock and then takes _db_lock, so the two could deadlock. The
    fake get_jobs asks another thread whether _db_lock is free (no waiting)."""
    import threading
    from unittest.mock import patch
    from app.db import queue as queue_module
    from app.db.queue import update_queue_item, upsert_queue_row

    pid, cid = _chapter_with_segments(["done", "unprocessed"])
    upsert_queue_row("job-l", pid, cid, status="running")
    update_queue_item("job-l", "cancelled")
    lock_free_when_jobs_read: list[bool] = []

    def get_jobs_probe():
        result: list[bool] = []
        probe = threading.Thread(target=lambda: result.append(_try_lock(queue_module._db_lock)))
        probe.start()
        probe.join()
        lock_free_when_jobs_read.append(result[0])
        return {}

    with patch("app.db.state.get_jobs", get_jobs_probe):
        queue_module.get_queue()

    assert lock_free_when_jobs_read and all(lock_free_when_jobs_read)


def _try_lock(lock) -> bool:
    if lock.acquire(blocking=False):
        lock.release()
        return True
    return False
