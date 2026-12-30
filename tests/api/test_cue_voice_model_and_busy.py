"""What decides whether a line's cue is acted, and when the model may be switched."""

import pytest

from app.db import create_chapter, create_project, sync_chapter_segments, update_segment
from app.db.queue import add_to_queue, update_queue_item
from app.engines.behavior import cue_support
from app.orchestration.tasks.segment_voice_settings import profile_synthesis_settings
from tests.api.test_api_voices_variant_tone_timbre_pace import _make_variant

SCHEMA = {"properties": {"model": {"default": "plain", "enum": ["plain", "acting"]}}}
BEHAVIOR = {
    "supports_prosody": True,
    "cue_models": {"setting": "model", "values": ["acting"], "recommended": "acting",
                   "recommended_label": "Acting", "labels": {"plain": "Plain"}},
}


@pytest.fixture
def voice(clean_db, voices_root, monkeypatch):
    from app.engines import behavior

    voices_root.mkdir(parents=True, exist_ok=True)
    _make_variant(voices_root, "CalmReader", "Default", engine="xtts")
    monkeypatch.setattr(behavior, "_load_manifest_behavior", lambda engine_id: {"synthesis_settings": ["model"]})
    return "CalmReader"


def test_cue_support_sends_what_a_voices_own_model_is_judged_against():
    support = cue_support(BEHAVIOR, SCHEMA, {"model": "acting"})

    assert support["values"] == ["acting"]
    assert support["default"] == "plain"
    assert support["labels"] == {"plain": "Plain"}


@pytest.mark.parametrize("own_model", ["plain", "acting"])
def test_a_model_saved_on_a_voice_is_what_the_render_sends_and_the_editor_reads(client, voice, own_model):
    response = client.post(f"/api/speaker-profiles/{voice}/settings", json={"model": own_model})
    assert response.status_code == 200, response.text

    listed = next(p for p in client.get("/api/speaker-profiles").json() if p["name"] == voice)

    assert listed["settings"]["model"] == own_model
    assert profile_synthesis_settings("xtts", voice) ["model"] == own_model


@pytest.mark.parametrize("status, busy", [("queued", True), ("running", True), ("done", False)])
def test_an_engine_is_busy_while_a_chapter_that_it_reads_is_queued_or_running(client, voice, status, busy):
    project = create_project("Busy")
    text = "One line here. A second line there."
    chapter = create_chapter(project, "C", text)
    sync_chapter_segments(chapter, text)
    from app.db.segments import get_chapter_segments

    for segment in get_chapter_segments(chapter):
        update_segment(segment["id"], speaker_profile_name=voice)
    job = add_to_queue(project, chapter)
    update_queue_item(job, status)

    assert client.get("/api/engines/xtts/busy").json() == {"busy": busy}
    assert client.get("/api/engines/other/busy").json() == {"busy": False}


def test_a_waiting_render_keeps_its_engine_busy_after_the_default_voice_changes(client, voice, voices_root):
    from app.db.models import Job
    from app.db.projects import update_project
    from app.db.state_jobs import put_job

    _make_variant(voices_root, "CloudReader", "Default", engine="voxtral")
    text = "A line with no voice of its own."
    project = create_project("Busy")
    chapter = create_chapter(project, "C", text)
    sync_chapter_segments(chapter, text)
    job = add_to_queue(project, chapter)
    put_job(Job(id=job, engine="xtts", status="queued", created_at=1.0, chapter_file="", speaker_profile=voice))
    update_project(project, speaker_profile_name="CloudReader")

    assert client.get("/api/engines/xtts/busy").json() == {"busy": True}
    assert client.get("/api/engines/voxtral/busy").json() == {"busy": False}
