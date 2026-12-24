import pytest
import os
import subprocess
from pathlib import Path
from unittest.mock import patch, MagicMock
from app.db.core import init_db, get_connection
from app.db.reconcile import (
    reconcile_project_audio, reconcile_all_chapter_statuses
)
from app.db.queue import reconcile_queue_status, upsert_queue_row
from app.db.projects import create_project
from app.db.chapters import create_chapter, get_chapter, update_chapter

@pytest.fixture
def db_conn(tmp_path):
    db_path = str(tmp_path / "test_reconcile.db")
    if os.path.exists(db_path):
        os.unlink(db_path)

    os.environ["DB_PATH"] = db_path
    import app.db.core
    import importlib
    importlib.reload(app.db.core)

    init_db()
    conn = get_connection()
    yield conn
    conn.close()
    if os.path.exists(db_path):
        os.unlink(db_path)

def test_reconcile_project_audio(db_conn, tmp_path):
    pid = create_project("P1")
    cid = create_chapter(pid, "C1")

    expected_file = "chapter.mp3"
    from app.core.config import get_chapter_dir
    c_dir = get_chapter_dir(pid, cid)
    c_dir.mkdir(parents=True, exist_ok=True)
    (c_dir / expected_file).write_bytes(b"mp3")

    # reconcile_project_audio resolves the chapter dir via StorageManager
    # (config.PROJECTS_DIR), the exact same code path get_chapter_dir() used
    # above to seed the fixture — no patch of get_chapter_dir is needed (it
    # isn't called by the code under test at all).
    with patch("subprocess.run") as mock_run:

        # Mock ffprobe result
        mock_res = MagicMock()
        mock_res.returncode = 0
        mock_res.stdout = "42.0\n"
        mock_run.return_value = mock_res

        reconcile_project_audio(pid)

        # Check DB
        with get_connection() as conn:
            row = conn.execute("SELECT audio_status, audio_file_path, audio_length_seconds FROM chapters WHERE id = ?", (cid,)).fetchone()
            assert row["audio_status"] == "done"
            assert row["audio_file_path"] == expected_file
            assert row["audio_length_seconds"] == 42.0

def test_reconcile_project_audio_not_found(db_conn, tmp_path):
    pid = create_project("P1")
    cid = create_chapter(pid, "C1")
    update_chapter(cid, audio_status="done", audio_file_path="old.wav")

    from app.core.config import get_chapter_dir
    c_dir = get_chapter_dir(pid, cid)
    c_dir.mkdir(parents=True, exist_ok=True)

    # No patch of get_chapter_dir needed — see comment in
    # test_reconcile_project_audio above; the code under test resolves the
    # same directory independently via StorageManager/config.PROJECTS_DIR.
    reconcile_project_audio(pid)

    with get_connection() as conn:
        row = conn.execute("SELECT audio_status FROM chapters WHERE id = ?", (cid,)).fetchone()
        assert row["audio_status"] == "unprocessed"

def test_reconcile_all_chapter_statuses(db_conn):
    pid = create_project("P1")
    cid1 = create_chapter(pid, "C1")
    cid2 = create_chapter(pid, "C2")
    cid3 = create_chapter(pid, "C3")

    update_chapter(cid1, audio_status="processing")
    update_chapter(cid2, audio_status="processing")
    update_chapter(cid3, audio_status="done", audio_file_path="") # Should be reset

    reconcile_all_chapter_statuses({cid1})

    with get_connection() as conn:
        r1 = conn.execute("SELECT audio_status FROM chapters WHERE id = ?", (cid1,)).fetchone()
        r2 = conn.execute("SELECT audio_status FROM chapters WHERE id = ?", (cid2,)).fetchone()
        r3 = conn.execute("SELECT audio_status FROM chapters WHERE id = ?", (cid3,)).fetchone()
        assert r1["audio_status"] == "processing"
        assert r2["audio_status"] == "unprocessed"
        assert r3["audio_status"] == "unprocessed"

def test_reconcile_all_empty_active(db_conn):
    pid = create_project("P1")
    cid = create_chapter(pid, "C1")
    update_chapter(cid, audio_status="processing")

    reconcile_all_chapter_statuses(set())
    with get_connection() as conn:
        row = conn.execute("SELECT audio_status FROM chapters WHERE id = ?", (cid,)).fetchone()
        assert row["audio_status"] == "unprocessed"


def test_reconcile_queue_status_does_not_reset_chapter_with_done_row(db_conn):
    """B3 regression: a chapter with a stale running row AND a done row must not be reset to unprocessed."""
    pid = create_project("P1")
    cid = create_chapter(pid, "C1")
    update_chapter(cid, audio_status="processed")

    # Insert a stale running row (not in active_ids, so reconcile will cancel it)
    stale_job_id = "stale-running-job"
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO processing_queue (id, project_id, chapter_id, status, engine) VALUES (?, ?, ?, 'running', 'kokoro')",
            (stale_job_id, pid, cid),
        )
        # Insert a done row for the same chapter
        conn.execute(
            "INSERT INTO processing_queue (id, project_id, chapter_id, status, engine) VALUES (?, ?, ?, 'done', 'kokoro')",
            ("done-job", pid, cid),
        )
        conn.commit()

    # Reconcile with no active jobs — stale running row should be cancelled
    reconcile_queue_status([])

    with get_connection() as conn:
        chapter = conn.execute("SELECT audio_status FROM chapters WHERE id = ?", (cid,)).fetchone()
        stale_row = conn.execute("SELECT status FROM processing_queue WHERE id = ?", (stale_job_id,)).fetchone()

    # Chapter must not have been reset; stale row must have been cancelled
    assert chapter["audio_status"] == "processed", (
        f"Expected 'processed' but got '{chapter['audio_status']}' — B3 regression"
    )
    assert stale_row["status"] == "cancelled"


def test_reconcile_probes_audio_with_the_database_lock_released(db_conn, monkeypatch):
    """R1 (#530): the chapter list's reconcile ran ffprobe while holding the
    global database lock, so every other database call waited on the probe."""
    import threading
    import app.db.reconcile as reconcile_mod

    pid = create_project("P-lock")
    cid = create_chapter(pid, "C1")
    from app.core.config import get_chapter_dir
    c_dir = get_chapter_dir(pid, cid)
    c_dir.mkdir(parents=True, exist_ok=True)
    (c_dir / "chapter.wav").write_bytes(b"RIFF")

    lock_free_during_probe = []

    def fake_ffprobe(cmd, *args, **kwargs):
        def try_lock():
            got = reconcile_mod._db_lock.acquire(timeout=2)
            if got:
                reconcile_mod._db_lock.release()
            lock_free_during_probe.append(got)
        other = threading.Thread(target=try_lock)
        other.start()
        other.join(timeout=5)
        return subprocess.CompletedProcess(cmd, 0, stdout="7.0\n")

    monkeypatch.setattr("app.utils.subprocess_utils.subprocess.run", fake_ffprobe)
    reconcile_project_audio(pid)

    assert lock_free_during_probe == [True]
    row = get_chapter(cid)
    assert row["audio_status"] == "done" and row["audio_length_seconds"] == 7.0


def test_reconcile_leaves_a_chapter_that_changed_during_the_scan(db_conn, monkeypatch):
    """A chapter queued while its file was probed keeps its new status."""
    pid = create_project("P-race")
    cid = create_chapter(pid, "C1")
    from app.core.config import get_chapter_dir
    c_dir = get_chapter_dir(pid, cid)
    c_dir.mkdir(parents=True, exist_ok=True)
    (c_dir / "chapter.wav").write_bytes(b"RIFF")

    def fake_ffprobe(cmd, *args, **kwargs):
        update_chapter(cid, audio_status="processing")
        return subprocess.CompletedProcess(cmd, 0, stdout="7.0\n")

    monkeypatch.setattr("app.utils.subprocess_utils.subprocess.run", fake_ffprobe)
    reconcile_project_audio(pid)

    assert get_chapter(cid)["audio_status"] == "processing"


def test_reconcile_leaves_a_chapter_whose_text_changed_during_the_scan(db_conn, monkeypatch):
    """R1 (#530 review): the guarded write checked status and file only. A text
    edit while the file was probed keeps status 'unprocessed' and the file
    name, so the guard passed and stale audio was marked done (#528)."""
    import time as _time

    pid = create_project("P-text-race")
    cid = create_chapter(pid, "C1")
    from app.core.config import get_chapter_dir
    c_dir = get_chapter_dir(pid, cid)
    c_dir.mkdir(parents=True, exist_ok=True)
    (c_dir / "chapter.wav").write_bytes(b"RIFF")
    rendered_at = _time.time()
    with get_connection() as conn:
        conn.execute(
            "UPDATE chapters SET audio_status = 'unprocessed', audio_file_path = 'chapter.wav',"
            " text_last_modified = ?, audio_generated_at = ? WHERE id = ?",
            (rendered_at - 10, rendered_at, cid),
        )
        conn.commit()

    def fake_ffprobe(cmd, *args, **kwargs):
        # The user saves new text while the file is probed.
        with get_connection() as conn:
            conn.execute(
                "UPDATE chapters SET text_last_modified = ?, audio_status = 'unprocessed' WHERE id = ?",
                (rendered_at + 10, cid),
            )
            conn.commit()
        return subprocess.CompletedProcess(cmd, 0, stdout="7.0\n")

    monkeypatch.setattr("app.utils.subprocess_utils.subprocess.run", fake_ffprobe)
    reconcile_project_audio(pid)

    assert get_chapter(cid)["audio_status"] == "unprocessed"
