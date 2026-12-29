"""#729: the job state lock is always taken before the database lock."""
from __future__ import annotations

import json
import logging
import threading
from unittest.mock import patch

import pytest

from app.db.chapters import create_chapter, update_chapter
from app.db.core import _db_lock, get_connection
from app.db.lock_order import LockOrderError
from app.db.projects import create_project
from app.db.queue import upsert_queue_row
from app.db.segments import sync_chapter_segments
from app.db.state_helpers import _STATE_LOCK


def test_state_lock_after_database_lock_is_refused():
    with _db_lock:
        with pytest.raises(LockOrderError):
            _STATE_LOCK.acquire()
    # Nothing was left held.
    assert not _STATE_LOCK.held_by_current_thread()


def test_reentry_in_the_right_order_is_allowed():
    with _STATE_LOCK, _db_lock, _STATE_LOCK, _db_lock:
        pass
    assert not _STATE_LOCK.held_by_current_thread() and not _db_lock.held_by_current_thread()


def test_production_warns_once_per_call_site(monkeypatch, caplog):
    monkeypatch.setattr("app.db.core._running_under_test", lambda: False)
    with caplog.at_level(logging.WARNING, logger="app.db.lock_order"):
        with _db_lock:
            for _ in range(3):
                with _STATE_LOCK:
                    pass
    assert len([r for r in caplog.records if r.name == "app.db.lock_order"]) == 1


def test_chapter_save_and_job_update_together_finish():
    """R1: a save held the database lock while it asked for the state lock, and
    a job update holds the state lock while it asks for the database lock."""
    from app.db import state_jobs
    from app.db.models import Job
    from app.domain import chunk_groups

    pid = create_project("Locks")
    cid = create_chapter(pid, "C", text_content="One line. Two lines.")
    state_jobs.put_job(Job(id="job-729", engine="xtts", chapter_file=cid, status="queued",
                           created_at=1.0, chapter_id=cid, project_id=pid))
    upsert_queue_row("job-729", pid, cid, status="queued")

    save_inside = threading.Event()
    job_holds_state = threading.Event()
    real_grouping = chunk_groups.build_chunk_groups
    real_queue_sync = __import__("app.db", fromlist=["update_queue_item"]).update_queue_item
    errors: list = []

    def grouping_while_job_updates(*args, **kwargs):
        save_inside.set()
        job_holds_state.wait(timeout=5)
        return real_grouping(*args, **kwargs)

    def queue_sync(*args, **kwargs):
        job_holds_state.set()
        return real_queue_sync(*args, **kwargs)

    def run(fn):
        def target():
            try:
                fn()
            except BaseException as exc:  # surfaced on the test thread
                errors.append(exc)
        return threading.Thread(target=target, daemon=True)

    def update_the_job():
        assert save_inside.wait(timeout=5)
        state_jobs.update_job("job-729", status="running")

    with patch.object(chunk_groups, "build_chunk_groups", grouping_while_job_updates), \
         patch("app.db.update_queue_item", queue_sync):
        threads = [
            run(lambda: update_chapter(cid, text_content="One line. Two lines. Three lines.")),
            run(update_the_job),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=5)

    assert not any(t.is_alive() for t in threads), "the save and the job update deadlocked"
    assert not errors
    assert job_holds_state.is_set(), "the job update never reached the queue row"


def test_new_chapter_save_resync_and_compact_keep_the_order():
    from app.domain.chapters.operations import compact_script_view

    pid = create_project("Order")
    cid = create_chapter(pid, "C", text_content="One. Two.")
    update_chapter(cid, text_content="One. Two. Three. Four. Five. Six.")
    sync_chapter_segments(cid, "One. Two. Three. Four. Five. Six.")
    compact_script_view(cid)
    with get_connection() as conn:
        rows = conn.execute("SELECT text_content FROM chapter_segments WHERE chapter_id = ?", (cid,)).fetchall()
    assert "".join(r[0] for r in rows).count("Six.") == 1


def test_voice_folder_sync_keeps_the_order(tmp_path):
    from app.db.speakers import list_speakers, sync_speakers_from_profiles

    voice = tmp_path / "Ada"
    (voice / "Default").mkdir(parents=True)
    (voice / "voice.json").write_text(json.dumps({"version": 2, "name": "Ada"}))
    (voice / "Default" / "profile.json").write_text(json.dumps({"variant_name": "Default"}))

    sync_speakers_from_profiles(tmp_path)

    assert "Ada" in {s["name"] for s in list_speakers()}


def test_legacy_metrics_import_keeps_the_order():
    from app.db.legacy_migration import migrate_db_performance_metrics
    from app.engines.voice_engines import get_default_profile_engine

    default_engine = get_default_profile_engine()
    blob = {"xtts_render_history": [{"chars": 10, "duration_seconds": 2.0, "completed_at": 5.0}]}
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)")
            cursor.execute("INSERT OR REPLACE INTO settings VALUES ('performance_metrics', ?)", (json.dumps(blob),))
            assert migrate_db_performance_metrics(cursor, default_engine=default_engine)
            conn.commit()


def test_v1_voice_reference_cleanup_keeps_the_order(tmp_path, monkeypatch):
    from app.core import config
    from app.domain.projects.migration import canonicalize_v1_voice_references, clear_v1_copied_line_voices

    voice = tmp_path / "Ada"
    (voice / "Default").mkdir(parents=True)
    (voice / "voice.json").write_text(json.dumps({"version": 2, "name": "Ada"}))
    (voice / "Default" / "profile.json").write_text(json.dumps({"variant_name": "Default"}))
    monkeypatch.setattr(config, "VOICES_DIR", tmp_path)

    pid = create_project("V1", speaker_profile_name="Ada - Default")
    cid = create_chapter(pid, "C", text_content="One. Two.")
    with get_connection() as conn:
        conn.execute("INSERT INTO characters (id, project_id, name, speaker_profile_name) VALUES ('c1', ?, 'A', 'Ada')", (pid,))
        conn.execute("UPDATE chapter_segments SET character_id = 'c1', speaker_profile_name = 'Ada' WHERE chapter_id = ?", (cid,))
        conn.commit()

    assert canonicalize_v1_voice_references(pid) == 1
    assert clear_v1_copied_line_voices(pid) == 2
