"""#529: a job update no longer rewrites state.json, or runs ffprobe, under the state lock.

* A progress-only update is visible to readers at once and reaches disk on a
  short debounce; any other change is written at once and carries it.
* The ffprobe that measures a finished job's audio runs before the state lock,
  so one long chapter cannot stall every other job update and reader.
* #531: state.json writes go through a uniquely named, fsynced temp file.
"""
from __future__ import annotations

import json
import subprocess
import threading
import time

import pytest

import app.db.state_helpers as sh
from app.db.chapters import create_chapter
from app.db.models import Job
from app.db.projects import create_project
from app.db.queue import upsert_queue_row
from app.db.state import get_jobs, put_job, update_job


@pytest.fixture
def state_file(tmp_path, monkeypatch):
    import app.db.state as state_module

    p = tmp_path / "state.json"
    p.write_text(json.dumps({"jobs": {}, "settings": {}}), encoding="utf-8")
    monkeypatch.setattr(state_module, "STATE_FILE", p, raising=False)
    monkeypatch.setattr(sh, "STATE_FILE", p, raising=False)
    with sh._STATE_LOCK:
        sh._invalidate_state_cache()
    yield p
    with sh._STATE_LOCK:
        sh._invalidate_state_cache()


def _on_disk(path):
    return json.loads(path.read_text(encoding="utf-8"))["jobs"]


def _running_job(jid="j1", **kw):
    return Job(id=jid, engine="xtts", status="running", created_at=1.0, started_at=time.time(), **kw)


def test_a_progress_tick_is_read_at_once_and_written_later(state_file):
    """R1: before #529 every progress tick rewrote the whole file at once."""
    put_job(_running_job())
    update_job("j1", progress=0.42)

    assert get_jobs()["j1"].progress == 0.42, "readers see the tick at once"
    assert _on_disk(state_file)["j1"]["progress"] == 0.0, "the tick is not written yet"

    sh.flush_state()
    assert _on_disk(state_file)["j1"]["progress"] == 0.42


def test_a_status_change_is_written_at_once_with_the_pending_tick(state_file):
    put_job(_running_job())
    update_job("j1", progress=0.42)
    update_job("j1", log="line two")

    on_disk = _on_disk(state_file)["j1"]
    assert on_disk["log"] == "line two"
    assert on_disk["progress"] == 0.42


def test_the_debounce_timer_writes_the_tick(state_file, monkeypatch):
    monkeypatch.setattr(sh, "STATE_FLUSH_DELAY_SECONDS", 0.01)
    put_job(_running_job())
    update_job("j1", progress=0.42)

    timer = sh._FLUSH_TIMER
    assert timer is not None
    timer.join(timeout=5)
    assert _on_disk(state_file)["j1"]["progress"] == 0.42


def test_an_external_write_wins_over_a_pending_tick(state_file):
    put_job(_running_job())
    update_job("j1", progress=0.42)
    state_file.write_text(json.dumps({"jobs": {}, "settings": {}}), encoding="utf-8")

    assert "j1" not in get_jobs()
    sh.flush_state()
    assert _on_disk(state_file) == {}


def test_the_finished_audio_is_measured_outside_the_state_lock(state_file, monkeypatch):
    """R1: before #529 ffprobe ran with the state lock held, so a reader on
    another thread could not finish until the probe returned."""
    from app.core.config import get_chapter_dir

    pid = create_project("probe-outside-lock")
    cid = create_chapter(pid, "C", text_content="A line.")
    chapter_dir = get_chapter_dir(pid, cid)
    chapter_dir.mkdir(parents=True, exist_ok=True)
    (chapter_dir / "chapter.wav").write_bytes(b"RIFF")
    put_job(Job(id="j-probe", engine="xtts", status="running", created_at=1.0,
                started_at=time.time(), project_id=pid, chapter_id=cid))
    upsert_queue_row("j-probe", project_id=pid, chapter_id=cid, status="running", engine="xtts")

    reader_finished = []
    real_run = subprocess.run

    def fake_ffprobe(cmd, *args, **kwargs):
        if not (cmd and cmd[0] == "ffprobe"):
            return real_run(cmd, *args, **kwargs)
        reader = threading.Thread(target=lambda: reader_finished.append(len(get_jobs())))
        reader.start()
        reader.join(timeout=3)
        return subprocess.CompletedProcess(cmd, 0, stdout="12.5\n")

    monkeypatch.setattr("app.utils.subprocess_utils.subprocess.run", fake_ffprobe)
    update_job("j-probe", status="done", output_wav="chapter.wav", progress=1.0)

    assert reader_finished, "a reader must not wait for ffprobe"
    from app.db.core import get_connection
    with get_connection() as conn:
        row = conn.execute("SELECT audio_length_seconds FROM chapters WHERE id = ?", (cid,)).fetchone()
    assert row["audio_length_seconds"] == 12.5


def test_state_json_write_uses_a_unique_fsynced_temp_file(state_file, monkeypatch):
    """R1 (#531): the temp file had a fixed name and was never fsynced."""
    synced = []
    real_fsync = sh.os.fsync
    monkeypatch.setattr(sh.os, "fsync", lambda fd: (synced.append(fd), real_fsync(fd)))

    put_job(_running_job())

    assert synced, "the temp file is flushed to disk before the rename"
    assert not (state_file.parent / "state.json.tmp").exists()
    assert list(state_file.parent.glob("*.tmp")) == []


def test_state_json_keeps_its_file_mode(state_file):
    """The unique temp file must not turn state.json owner-only."""
    state_file.chmod(0o644)
    put_job(_running_job())
    assert state_file.stat().st_mode & 0o777 == 0o644
