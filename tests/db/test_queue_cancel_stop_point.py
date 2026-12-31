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


def test_cancelled_forced_rerender_counts_only_lines_it_rendered(db):
    """#515, R1: a forced re-render cancelled after 3 of 40 lines showed
    "Stopped at 40 of 40", because the 37 lines not yet rendered again were
    still done from the earlier render. The queue row itself records that the
    job was forced; no job state is written here, as for a job the state has
    already pruned (it keeps only the newest 50 finished jobs)."""
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"] * 40)
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET audio_generated_at = 100.0 WHERE chapter_id = ?", (cid,))
        conn.commit()
    upsert_queue_row("job-f", pid, cid, status="queued", force_rerender=True)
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
    assert row["force_rerender"] is True
    assert row["cancelled_segments_done"] == 3
    assert row["cancelled_segments_total"] == 40


def test_add_to_queue_records_a_forced_rerender(db):
    """R1: the chapter enqueue is where the flag first reaches the row."""
    from app.db.queue import add_to_queue
    pid, cid = _chapter_with_segments(["done"])
    qid = add_to_queue(pid, cid, force_rerender=True)
    assert _row(qid)["force_rerender"] is True


def test_a_later_upsert_without_the_flag_keeps_it(db):
    """The enqueue writes the row and then upserts its display metadata; the
    second write names no flag and must not clear it."""
    from app.db.queue import add_to_queue, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"])
    qid = add_to_queue(pid, cid, force_rerender=True)
    upsert_queue_row(qid, pid, cid, status="queued", custom_title="Chapter 1", engine="xtts")
    assert _row(qid)["force_rerender"] is True


def test_rows_default_to_not_forced(db):
    from app.db.queue import add_to_queue, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"])
    qid = add_to_queue(pid, cid)
    upsert_queue_row("job-sys", status="queued", engine="voice_test")
    assert _row(qid)["force_rerender"] is False
    assert _row("job-sys")["force_rerender"] is False


def test_cancelled_plain_render_still_counts_lines_kept_from_before(db):
    """Control: a resume keeps finished lines, and they count as rendered."""
    from app.db.queue import update_queue_item, upsert_queue_row
    pid, cid = _chapter_with_segments(["done"] * 30 + ["unprocessed"] * 10)
    upsert_queue_row("job-p", pid, cid, status="queued")
    update_queue_item("job-p", "running")
    update_queue_item("job-p", "cancelled")
    assert _row("job-p")["cancelled_segments_done"] == 30


def test_stop_points_for_many_chapters_take_one_segment_query(db, monkeypatch):
    """R1 (#530): one SELECT on chapter_segments ran per cancelled chapter."""
    import app.db.queue as queue_mod
    from app.db.queue import update_queue_item, upsert_queue_row

    for n in range(3):
        pid, cid = _chapter_with_segments(["done", "unprocessed"])
        upsert_queue_row(f"job-{n}", pid, cid, status="running")
        update_queue_item(f"job-{n}", "cancelled")

    statements = []
    real_get_connection = queue_mod.get_connection

    def traced_connection():
        conn = real_get_connection()
        conn.set_trace_callback(statements.append)
        return conn

    monkeypatch.setattr(queue_mod, "get_connection", traced_connection)
    rows = {r["id"]: r for r in queue_mod.get_queue()}

    assert [rows[f"job-{n}"]["cancelled_segments_done"] for n in range(3)] == [1, 1, 1]
    segment_reads = [s for s in statements if "FROM chapter_segments" in s and "processing_queue" not in s]
    assert len(segment_reads) == 1


def test_waiting_job_order_is_oldest_first_queued_before_waiting_on_a_tie(db):
    from app.db.queue import list_waiting_job_order

    with get_connection() as conn:
        rows = [
            ("w-late", "waiting_for_resources", 30.0),
            ("q-tie", "queued", 20.0),
            ("w-tie", "waiting_for_resources", 20.0),
            ("q-none", "queued", None),
            ("running", "running", 1.0),
            ("q-early", "queued", 10.0),
        ]
        conn.executemany(
            "INSERT INTO processing_queue (id, status, created_at) VALUES (?, ?, ?)", rows,
        )
        conn.commit()

    assert list_waiting_job_order() == ["q-none", "q-early", "q-tie", "w-tie", "w-late"]
