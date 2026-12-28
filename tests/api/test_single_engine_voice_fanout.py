"""A chapter whose voices all use an engine without ``segment_orchestration``
must still render line by line, each line with its own voice.

It used to be sent as one whole-chapter request with no per-line voice. The
engine registry and the orchestrator are the faked boundaries.
"""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core import config
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.queue import get_queue
from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segment
from app.db.state import get_jobs, update_settings
from app.orchestration.scheduler.orchestrator import create_orchestrator
from app.orchestration.scheduler.recovery import load_recoverable_task_contexts
from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask

ENGINE = "elevenlabs"
ROUTE = "app.api.routers.generation_chapters"
SHARED = "app.api.routers.generation_shared"

client = TestClient(app)


@pytest.fixture
def two_voices(tmp_path, monkeypatch):
    voices = tmp_path / "voices"
    for name in ("VoiceA", "VoiceB"):
        variant = voices / name / "Default"
        variant.mkdir(parents=True)
        (voices / name / "voice.json").write_text(json.dumps({"id": name, "default_variant": "Default"}))
        (variant / "profile.json").write_text(json.dumps({"engine": ENGINE}))
    monkeypatch.setattr(config, "VOICES_DIR", voices)
    # The engine is installed, as far as the TTS Server registry says.
    monkeypatch.setattr(
        "app.engines.voice_engines._get_registry_manifests",
        lambda: [{"engine_id": "xtts"}, {"engine_id": ENGINE}],
    )


def _chapter() -> tuple[str, str]:
    # A default voice left behind by another test must not join this chapter.
    update_settings({"default_speaker_profile": ""})
    pid = create_project("Single cloud engine")
    cid = create_chapter(pid, "C", text_content="First line.\n\nSecond line.")
    sync_chapter_segments(cid, "First line.\n\nSecond line.")
    first, second = get_chapter_segments(cid)[:2]
    update_segment(first["id"], speaker_profile_name="VoiceA")
    update_segment(second["id"], speaker_profile_name="VoiceB")
    return pid, cid


def _bridge() -> MagicMock:
    bridge = MagicMock()
    bridge.describe_registry.return_value = [
        {"engine_id": ENGINE, "enabled": True, "can_enable": True, "status": "ready"},
    ]
    bridge.is_engine_enabled.return_value = True
    return bridge


def _submit(call) -> tuple[dict, ChapterSynthesisTask]:
    orchestrator = MagicMock()
    with patch(f"{SHARED}.create_voice_bridge", return_value=_bridge()), \
         patch("app.engines.bridge.create_voice_bridge", return_value=_bridge()), \
         patch(f"{SHARED}.create_orchestrator", return_value=orchestrator), \
         patch(f"{ROUTE}.create_orchestrator", return_value=orchestrator):
        response = call()
    assert response.status_code == 200, response.json()
    return response.json(), orchestrator.submit.call_args.args[0]


def _assert_fans_out_per_voice(task) -> None:
    assert isinstance(task, ChapterSynthesisTask)
    assert task.engine_id == "mixed"
    children, _ = task._fan_out_chapter()
    assert [(child.engine_id, child.group["profile_name"]) for child in children] == [
        (ENGINE, "VoiceA"), (ENGINE, "VoiceB"),
    ]


def test_enqueue_fans_out_and_recovery_rebuilds_the_same_task(two_voices):
    pid, cid = _chapter()

    body, task = _submit(lambda: client.post(
        "/api/processing_queue", data={"project_id": pid, "chapter_id": cid},
    ))

    _assert_fans_out_per_voice(task)
    queue_id = body["queue_id"]
    assert get_jobs()[queue_id].engine == "mixed"
    assert next(row for row in get_queue() if row["id"] == queue_id)["engine"] == "mixed"

    context = next(c for c in load_recoverable_task_contexts() if c.task_id == queue_id)
    _assert_fans_out_per_voice(create_orchestrator()._reconstruct_task(context))


def test_bake_fans_out_per_voice(two_voices):
    _, cid = _chapter()

    body, task = _submit(lambda: client.post(f"/api/generation/bake/{cid}"))

    _assert_fans_out_per_voice(task)
    assert get_jobs()[body["job_id"]].engine == "mixed"
