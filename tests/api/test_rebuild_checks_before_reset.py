"""A rebuild is one request: every check runs before any audio is deleted.

The browser used to reset the chapter first and queue second, so a refused
queue request left the chapter with no audio at all.
"""
from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core.config import get_chapter_dir
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.queue import get_queue, upsert_queue_row
from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segment
from app.db.state import get_jobs, put_job, update_settings
from app.db.models import Job

ROUTE = "app.api.routers.generation_chapters"
SHARED = "app.api.routers.generation_shared"

client = TestClient(app)


@pytest.fixture
def rendered_chapter():
    update_settings({"default_speaker_profile": "Voice"})
    pid = create_project("Rebuild")
    cid = create_chapter(pid, "C", text_content="One line.")
    sync_chapter_segments(cid, "One line.")
    segment = get_chapter_segments(cid)[0]
    wav = get_chapter_dir(pid, cid) / "segments" / f"{segment['id']}.wav"
    wav.parent.mkdir(parents=True, exist_ok=True)
    wav.write_bytes(b"audio")
    update_segment(segment["id"], audio_status="done", audio_file_path=wav.name)
    return pid, cid, wav


@contextmanager
def _fake_engines(engine_enabled: bool):
    bridge = MagicMock()
    bridge.describe_registry.return_value = []
    bridge.is_engine_enabled.return_value = engine_enabled
    orchestrator = MagicMock()
    with patch(f"{ROUTE}._validate_generation_engines", return_value=None), \
         patch(f"{ROUTE}.resolve_tts_engine_for_profiles", return_value=("xtts", False)), \
         patch(f"{ROUTE}._engines_for_profiles", return_value=["xtts"]), \
         patch(f"{SHARED}.create_voice_bridge", return_value=bridge), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch(f"{ROUTE}._build_chapter_synthesis_task", return_value=MagicMock(script=[])), \
         patch(f"{ROUTE}.create_orchestrator", return_value=orchestrator), \
         patch("app.orchestration.scheduler.orchestrator.create_orchestrator", return_value=orchestrator):
        yield orchestrator


def _post_rebuild(pid, cid):
    return client.post(
        "/api/processing_queue", data={"project_id": pid, "chapter_id": cid, "force_rerender": "true"},
    )


def _rebuild(pid, cid, *, engine_enabled: bool):
    with _fake_engines(engine_enabled) as orchestrator:
        return _post_rebuild(pid, cid), orchestrator


def test_refused_rebuild_leaves_the_audio_and_line_states(rendered_chapter):
    pid, cid, wav = rendered_chapter

    response, _ = _rebuild(pid, cid, engine_enabled=False)

    assert response.status_code == 400
    assert wav.read_bytes() == b"audio"
    segment = get_chapter_segments(cid)[0]
    assert (segment["audio_status"], segment["audio_file_path"]) == ("done", wav.name)


def test_accepted_rebuild_cancels_the_active_job_and_clears_audio(rendered_chapter):
    pid, cid, wav = rendered_chapter
    put_job(Job(id="old-job", project_id=pid, chapter_id=cid, engine="xtts", status="running", created_at=1.0))

    response, orchestrator = _rebuild(pid, cid, engine_enabled=True)

    assert response.status_code == 200, response.json()
    orchestrator.cancel.assert_any_call("old-job")
    # Only the old job: the reset runs before the new one is written.
    assert orchestrator.cancel.call_count == 1
    assert not wav.exists()
    assert get_chapter_segments(cid)[0]["audio_status"] == "unprocessed"
    assert get_jobs()[response.json()["queue_id"]].status == "queued"


def test_rebuild_is_not_refused_once_its_audio_is_gone(rendered_chapter):
    """An engine switched off after the reset fails the job, not the request."""
    pid, cid, wav = rendered_chapter

    with _fake_engines(True), \
         patch(f"{SHARED}.create_voice_bridge") as make_bridge:
        make_bridge.return_value.describe_registry.return_value = []
        make_bridge.return_value.is_engine_enabled.side_effect = lambda _engine: wav.exists()
        response = _post_rebuild(pid, cid)

    assert response.status_code == 200, response.json()
    assert not wav.exists()


def test_overlapping_rebuilds_leave_one_queue_row(rendered_chapter):
    """The second rebuild's reset must not land while the first is writing its row."""
    pid, cid, _ = rendered_chapter
    first_is_writing, second_is_done = threading.Event(), threading.Event()

    def upsert(*args, **kwargs):
        if not first_is_writing.is_set():
            first_is_writing.set()
            # Without the lock the whole second request fits in here.
            second_is_done.wait(timeout=1)
        return upsert_queue_row(*args, **kwargs)

    with _fake_engines(True), \
         patch(f"{ROUTE}.upsert_queue_row", side_effect=upsert), \
         ThreadPoolExecutor(2) as pool:
        first = pool.submit(_post_rebuild, pid, cid)
        assert first_is_writing.wait(timeout=10)
        second = pool.submit(_post_rebuild, pid, cid)
        second.add_done_callback(lambda _: second_is_done.set())
        assert [first.result().status_code, second.result().status_code] == [200, 200]

    assert len([row for row in get_queue() if row["chapter_id"] == cid]) == 1
