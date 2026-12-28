"""A chapter rebuilt after a restart must resolve the same voices and engines
as the live render did."""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core import config
from app.db.chapters import create_chapter
from app.db.projects import create_project, update_project
from app.db.queue import upsert_queue_row
from app.db.segments import sync_chapter_segments
from app.db.state import update_settings
from app.orchestration.scheduler.orchestrator import create_orchestrator
from app.orchestration.scheduler.recovery import load_recoverable_task_contexts
from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask
from app.orchestration.tasks.synthesis import SynthesisTask

ENGINE = "elevenlabs"
SHARED = "app.api.routers.generation_shared"
client = TestClient(app)


@pytest.fixture(autouse=True)
def cloud_voices(tmp_path, monkeypatch):
    voices = tmp_path / "voices"
    for name in ("BookVoice", "GlobalVoice"):
        variant = voices / name / "Default"
        variant.mkdir(parents=True)
        (voices / name / "voice.json").write_text(json.dumps({"id": name, "default_variant": "Default"}))
        (variant / "profile.json").write_text(json.dumps({"engine": ENGINE}))
    monkeypatch.setattr(config, "VOICES_DIR", voices)
    monkeypatch.setattr(
        "app.engines.voice_engines._get_registry_manifests",
        lambda: [{"engine_id": "xtts"}, {"engine_id": ENGINE}],
    )
    update_settings({"default_speaker_profile": ""})


def _chapter() -> tuple[str, str]:
    pid = create_project("Recovery voices")
    cid = create_chapter(pid, "C", text_content="A line.")
    sync_chapter_segments(cid, "A line.")
    return pid, cid


def _voices(task) -> list[tuple[str, str]]:
    assert isinstance(task, ChapterSynthesisTask)
    children, _ = task._fan_out_chapter()
    return [(child.engine_id, child.group["profile_name"]) for child in children]


def _recovered(task_id: str):
    context = next(c for c in load_recoverable_task_contexts() if c.task_id == task_id)
    return create_orchestrator()._reconstruct_task(context)


@pytest.mark.parametrize("default", ["BookVoice", "GlobalVoice"])
def test_recovered_lines_use_the_same_default_voice_as_live(default):
    pid, cid = _chapter()
    if default == "BookVoice":
        update_project(pid, speaker_profile_name=default)
    else:
        update_settings({"default_speaker_profile": default})
    bridge = MagicMock()
    bridge.describe_registry.return_value = [
        {"engine_id": ENGINE, "enabled": True, "can_enable": True, "status": "ready"},
    ]
    bridge.is_engine_enabled.return_value = True
    orchestrator = MagicMock()

    with patch(f"{SHARED}.create_voice_bridge", return_value=bridge), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch(f"{SHARED}.create_orchestrator", return_value=orchestrator), \
         patch("app.api.routers.generation_chapters.create_orchestrator", return_value=orchestrator):
        response = client.post("/api/processing_queue", data={"project_id": pid, "chapter_id": cid})

    assert response.status_code == 200, response.json()
    live = _voices(orchestrator.submit.call_args.args[0])
    assert live == [(ENGINE, default)]
    assert _voices(_recovered(response.json()["queue_id"])) == live


def test_a_whole_chapter_row_queued_under_a_cloud_engine_recovers_line_by_line():
    pid, cid = _chapter()
    update_settings({"default_speaker_profile": "GlobalVoice"})
    upsert_queue_row("old-row", project_id=pid, chapter_id=cid, status="queued", engine=ENGINE)

    task = _recovered("old-row")

    assert task.engine_id == "mixed"
    assert _voices(task) == [(ENGINE, "GlobalVoice")]


def test_a_segment_row_keeps_its_recovery_path():
    pid, cid = _chapter()
    upsert_queue_row("seg-row", project_id=pid, chapter_id=cid, status="queued", engine=ENGINE)
    context = next(c for c in load_recoverable_task_contexts() if c.task_id == "seg-row")
    context.payload["segment_ids"] = ["s1"]

    task = create_orchestrator()._reconstruct_task(context)

    assert isinstance(task, SynthesisTask)
    assert task.engine_id == ENGINE
