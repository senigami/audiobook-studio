"""Audition renders one line in several voices as scratch jobs, never as chapter audio."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from app.core import config
from app.orchestration.tasks.sample_test import SampleTestTask

LINE = "Who goes there, in the dark?"


def _make_profile(voices_root, name, engine):
    profile_root = voices_root / name
    profile_root.mkdir(parents=True, exist_ok=True)
    (profile_root / "voice.json").write_text(json.dumps({"version": 2, "name": name}))
    profile_dir = profile_root / "Default"
    profile_dir.mkdir(parents=True, exist_ok=True)
    (profile_dir / "profile.json").write_text(json.dumps({"variant_name": "Default", "engine": engine}))
    return profile_dir


@pytest.fixture
def bridge():
    """The engine boundary: a local engine, a cloud engine and one that is off."""
    fake = MagicMock()
    fake.describe_registry.return_value = [
        {"engine_id": "localvox", "enabled": True, "cloud": False, "local": True},
        {"engine_id": "skyvox", "enabled": True, "cloud": True, "local": False},
        {"engine_id": "offvox", "enabled": False, "cloud": False, "local": True},
    ]
    fake.check_readiness.return_value = (True, "")
    with patch("app.api.routers.audition.create_voice_bridge", return_value=fake), \
            patch("app.api.routers.voices_helpers.create_voice_bridge", return_value=fake):
        yield fake


@pytest.fixture
def voices(clean_db, voices_root, bridge):
    voices_root.mkdir(parents=True, exist_ok=True)
    return {
        "Aria": _make_profile(voices_root, "Aria", "localvox"),
        "Bram": _make_profile(voices_root, "Bram", "localvox"),
        "Cleo": _make_profile(voices_root, "Cleo", "localvox"),
        "Sky": _make_profile(voices_root, "Sky", "skyvox"),
        "Dusty": _make_profile(voices_root, "Dusty", "offvox"),
    }


def _audition(client, **body):
    with patch("app.orchestration.scheduler.orchestrator.TaskOrchestrator.submit") as submit:
        response = client.post("/api/audition", json=body)
    return response, [call.args[0] for call in submit.call_args_list]


def test_one_line_in_three_voices_queues_three_scratch_renders(voices, client):
    response, tasks = _audition(client, text=LINE, voices=["Aria", "Bram", "Cleo"])

    assert response.status_code == 200, response.text
    results = response.json()["results"]
    assert [r["voice"] for r in results] == ["Aria", "Bram", "Cleo"]
    assert len(tasks) == 3 and all(isinstance(task, SampleTestTask) for task in tasks)
    scratch = Path(config.TRANSIENT_DIR) / "voice-ab-test"
    for result, task in zip(results, tasks):
        assert task.task_id == result["job_id"]
        assert task.test_text == LINE
        assert task.speaker_profile == result["voice"]
        assert task.output_path == scratch / result["job_id"] / "render.wav"
        assert result["audio_url"] == f"/out/voice-ab-test/{result['job_id']}/render.mp3"
        assert task.describe().task_type == "sample_test"


def test_an_audition_render_never_lands_in_a_book_or_a_voice_folder(voices, client, voices_root):
    _response, tasks = _audition(client, text=LINE, voices=["Aria", "Bram"])

    for task in tasks:
        assert Path(config.PROJECTS_DIR) not in task.output_path.parents
        assert voices_root not in task.output_path.parents


def test_an_audition_does_not_rewrite_what_the_voice_sample_says(voices, client):
    _response, tasks = _audition(client, text=LINE, voices=["Aria", "Bram"])
    task = SampleTestTask.from_task_context(tasks[0].describe())
    assert task.record_preview is False

    engine = MagicMock()
    engine.synthesize.side_effect = lambda request: (
        Path(request["output_path"]).parent.mkdir(parents=True, exist_ok=True),
        Path(request["output_path"]).write_bytes(b"wav"),
        {"status": "ok"},
    )[-1]
    with patch("app.engines.bridge.create_voice_bridge", return_value=engine), \
            patch("app.engines.audio_ops.finalize_sample_artifact", side_effect=lambda path: path), \
            patch("app.db.speakers.update_speaker_settings") as update:
        result = task.run()

    assert result.status == "completed"
    update.assert_not_called()


def test_a_voice_test_still_records_its_preview_text(voices, client):
    task = SampleTestTask(
        task_id="test-1", speaker_profile="Aria", engine_id="localvox",
        output_path=Path(config.TRANSIENT_DIR) / "voice-ab-test" / "keep" / "render.wav", test_text="Sample line.",
    )
    assert SampleTestTask.from_task_context(task.describe()).record_preview is True


def test_a_cloud_voice_is_not_rendered_until_the_person_agrees(voices, client):
    response, tasks = _audition(client, text=LINE, voices=["Aria", "Sky"])

    assert response.status_code == 409
    body = response.json()
    assert body["status"] == "confirm_cloud"
    assert body["cloud_voices"] == ["Sky"]
    assert tasks == []


def test_a_cloud_voice_renders_once_the_person_has_agreed(voices, client):
    response, tasks = _audition(client, text=LINE, voices=["Aria", "Sky"], allow_cloud=True)

    assert response.status_code == 200
    assert [(r["voice"], r["cloud"]) for r in response.json()["results"]] == [("Aria", False), ("Sky", True)]
    assert len(tasks) == 2


@pytest.mark.parametrize("allow", ["true", 1, "yes"])
def test_only_a_real_true_counts_as_agreeing(voices, client, allow):
    response, tasks = _audition(client, text=LINE, voices=["Aria", "Sky"], allow_cloud=allow)

    assert response.status_code == 409
    assert tasks == []


@pytest.mark.parametrize("chosen", [[], ["Aria"], ["Aria", "Aria"], ["Aria", "Bram", "Cleo", "Sky", "Dusty"], "Aria", [1, 2]])
def test_two_to_four_different_voices_are_needed(voices, client, chosen):
    response, tasks = _audition(client, text=LINE, voices=chosen, allow_cloud=True)

    assert response.status_code == 400
    assert tasks == []


@pytest.mark.parametrize("text", ["", "   ", "x" * 501])
def test_the_line_must_be_short_and_not_blank(voices, client, text):
    response, tasks = _audition(client, text=text, voices=["Aria", "Bram"])

    assert response.status_code == 400
    assert tasks == []


def test_one_bad_voice_queues_nothing_at_all(voices, client):
    for chosen, status in ((["Aria", "Nobody"], 404), (["Aria", "Dusty"], 400), (["Aria", "../../etc"], 400)):
        response, tasks = _audition(client, text=LINE, voices=chosen)
        assert response.status_code == status, chosen
        assert tasks == []


def test_nothing_is_sent_while_the_engine_list_cannot_be_read(voices, client, bridge):
    from app.engines.errors import EngineUnavailableError

    bridge.describe_registry.side_effect = EngineUnavailableError("starting")

    response, tasks = _audition(client, text=LINE, voices=["Aria", "Sky"], allow_cloud=True)

    assert response.status_code == 503
    assert tasks == []


def test_the_route_takes_json_only(voices, client):
    response = client.post(
        "/api/audition", content=json.dumps({"text": LINE, "voices": ["Aria", "Bram"]}),
        headers={"Content-Type": "text/plain"},
    )
    assert response.status_code == 415
