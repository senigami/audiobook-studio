"""#573: reading a chapter's lines never holds the database lock while it waits for the job state lock."""
from __future__ import annotations

import threading
from unittest.mock import patch

from app.db import update_segments_bulk
from app.db.chapters import create_chapter
from app.db.core import _db_lock, get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, sync_chapter_segments


class _WatchedLock:
    """The job state lock, reporting when another thread starts waiting for it."""

    def __init__(self) -> None:
        self.inner = threading.RLock()
        self.other_thread_waiting = threading.Event()
        self._owner = threading.current_thread()

    def __enter__(self):
        if threading.current_thread() is not self._owner:
            self.other_thread_waiting.set()
        self.inner.acquire()
        return self

    def __exit__(self, *_exc):
        self.inner.release()
        return False


def test_chapter_read_and_job_update_together_finish():
    """R1: before the fix the read held the database lock while it waited for
    the job state lock, so a job update holding the state lock (update_job
    takes it, then the database lock) could never get the database lock."""
    pid = create_project("Locks")
    cid = create_chapter(pid, "C", text_content="One line. Two lines.")
    sync_chapter_segments(cid, "One line. Two lines.")
    stuck_id = get_chapter_segments(cid)[0]["id"]
    update_segments_bulk([stuck_id], audio_status="processing")

    state_lock = _WatchedLock()
    read_result: list = []

    with patch("app.db.state_jobs._STATE_LOCK", state_lock):
        # This thread plays update_job: it holds the state lock first.
        state_lock.inner.acquire()
        reader = threading.Thread(target=lambda: read_result.append(get_chapter_segments(cid)), daemon=True)
        reader.start()
        try:
            assert state_lock.other_thread_waiting.wait(timeout=10), "the read never asked for the job state"
            # ...and now needs the database lock, as update_job does.
            got_db_lock = _db_lock.acquire(timeout=5)
            if got_db_lock:
                _db_lock.release()
        finally:
            state_lock.inner.release()
        reader.join(timeout=10)

    assert got_db_lock, "the chapter read held the database lock while waiting for the job state lock"
    assert not reader.is_alive()
    # No render is running, so the stuck line is reset, in the answer and in the database.
    row = next(r for r in read_result[0] if r["id"] == stuck_id)
    assert row["audio_status"] == "unprocessed"
    with get_connection() as conn:
        stored = conn.execute("SELECT audio_status FROM chapter_segments WHERE id = ?", (stuck_id,)).fetchone()
    assert stored["audio_status"] == "unprocessed"
