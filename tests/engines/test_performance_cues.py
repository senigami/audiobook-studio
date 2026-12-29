"""Cue support is declared by manifest and saved settings, and the cue reaches the engine."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.engines.behavior import cue_support
from app.tts_server.plugin_loader import PluginLoadError
from app.tts_server.plugin_manifest import _validate_cue_models, _validate_cue_unsupported

MODELS = {"setting": "model", "values": ["m4", "m3"], "recommended": "m4", "recommended_label": "Four", "labels": {"m2": "Two"}}
ACTS = {"supports_prosody": True, "cue_models": MODELS}


def _schema(*offered):
    return {"properties": {"model": {"enum": list(offered), "default": "m2"}}}


@pytest.mark.parametrize("bad", [[], {}, {**MODELS, "values": []}, {**MODELS, "recommended": "other"}, {**MODELS, "labels": []}])
def test_a_wrong_cue_models_shape_is_refused_by_name(bad):
    with pytest.raises(PluginLoadError, match="behavior.cue_models in tts_demo"):
        _validate_cue_models(bad, "tts_demo")


def test_a_manifest_without_cue_models_still_loads():
    _validate_cue_models(None, "tts_demo")
    _validate_cue_models(MODELS, "tts_demo")


def test_support_follows_the_manifest_and_saved_setting():
    assert cue_support({}, {}, {})["status"] == "none"
    assert cue_support({"supports_emotion_style": True}, {}, {})["status"] == "acts"
    needs = cue_support(ACTS, _schema("m2", "m4"), {})
    assert (needs["status"], needs["current_label"], needs["recommended"]) == ("needs_setting", "Two", "m4")
    assert cue_support(ACTS, _schema("m2", "m4"), {"model": "m3"})["status"] == "acts"


def test_a_model_the_key_does_not_offer_is_not_recommended():
    assert cue_support(ACTS, _schema("m2"), {})["recommended"] is None


@pytest.mark.parametrize("performance", [{"delivery": {"volume": "whisper"}}, None])
def test_a_mixed_render_sends_the_cue_as_the_script(tmp_path, performance):
    from tts_engines.tts_mixed import handler

    with patch("app.jobs.handlers.bridge_helpers.create_voice_bridge") as bridge, \
         patch.object(handler, "get_speaker_settings", return_value={}):
        bridge.return_value.synthesize.return_value = {}
        handler._render_segment("demo", "Hi.", "Voice", tmp_path / "a.wav", False, print, lambda: False, performance=performance)
    sent = bridge.return_value.synthesize.call_args.args[0]
    assert sent["script"] == ([{"text": "Hi.", "performance": performance}] if performance else None)


@pytest.mark.parametrize("behavior,carried", [(ACTS, True), ({}, False)])
def test_a_plain_render_carries_the_cue_only_to_an_engine_that_acts(behavior, carried):
    from app.domain import chunk_groups
    from app.engines.behavior import export_capabilities_for

    row = {"id": "s1", "text_content": "Hi.", "performance_data": {"kind": "narration", "performance": {"delivery": {"volume": "whisper"}}}}
    capabilities = export_capabilities_for("demo", behavior=behavior)
    with patch.object(chunk_groups, "export_capabilities_for", return_value=capabilities), \
         patch.object(chunk_groups, "resolve_profile_engine", return_value="demo"):
        group = chunk_groups.segment_row_as_group(row, "Voice")
    assert ("performance" in group) is carried


def test_the_engine_detail_says_whether_cues_are_acted(tmp_path):
    from types import SimpleNamespace

    from app.tts_server.health import build_engine_detail

    plugin = SimpleNamespace(
        engine_id="demo", display_name="Demo", plugin_dir=tmp_path, verified=True, load_error=None, dependencies_satisfied=True,
        missing_dependencies=[], manifest={"behavior": ACTS}, settings_schema=_schema("m2", "m4"),
        engine=None, setup_message=None, verification_error=None,
    )
    assert build_engine_detail(plugin, {})["cue_support"]["status"] == "needs_setting"


def test_changing_a_cue_marks_only_that_line_for_rendering(tmp_path, monkeypatch):
    from app.db.core import get_connection, init_db
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segment

    monkeypatch.setenv("DB_PATH", str(tmp_path / "cues.db"))
    init_db()
    cid = create_chapter(create_project("Book"), "One")
    sync_chapter_segments(cid, "First line. Second line.")
    first, second = [row["id"] for row in get_chapter_segments(cid)][:2]
    for sid in (first, second):
        update_segment(sid, broadcast=False, audio_status="done", audio_file_path=f"{sid}.wav")

    update_segment(first, broadcast=False, performance_data={"kind": "narration", "performance": {"delivery": {"volume": "shout"}}})

    # Read the rows as stored: the reading path also heals rows whose audio file is missing.
    with get_connection() as conn:
        status = dict(conn.execute("SELECT id, audio_status FROM chapter_segments").fetchall())
    assert (status[first], status[second]) == ("unprocessed", "done")


@pytest.mark.parametrize("bad", ["pitch", ["loudness"], [1]])
def test_a_wrong_cue_unsupported_shape_is_refused(bad):
    with pytest.raises(PluginLoadError, match="behavior.cue_unsupported in tts_demo"):
        _validate_cue_unsupported(bad, "tts_demo")


def test_cue_support_reports_the_fields_the_engine_cannot_act():
    assert cue_support({**ACTS, "cue_unsupported": ["pitch"]}, _schema("m4"), {"model": "m4"})["unsupported"] == ["pitch"]
    assert cue_support(ACTS, _schema("m4"), {"model": "m4"})["unsupported"] == []


@pytest.mark.parametrize("request_body,status", [({"model": "m2"}, 200), ({"enabled": True}, 400)])
def test_an_engine_already_on_can_change_a_setting_while_unverified(tmp_path, request_body, status):
    from types import SimpleNamespace

    from fastapi.testclient import TestClient

    from app.tts_server import server

    plugin = SimpleNamespace(
        engine_id="demo", plugin_dir=tmp_path, verified=False, manifest={}, verification_error=None,
        engine=SimpleNamespace(settings_schema=lambda: _schema("m2", "m4")),
    )
    with patch.object(server, "_plugin_by_id", return_value=plugin), \
         patch.object(server, "load_settings", return_value={"model": "m4", "enabled": True}), \
         patch.object(server, "save_settings") as save, \
         patch.object(server, "engine_status", return_value="unverified"), \
         patch("app.tts_server.settings_store.save_state"), \
         patch("app.tts_server.settings_store.calculate_verification_metadata", return_value={}):
        response = TestClient(server.app).put("/engines/demo/settings", json={"settings": request_body})
    assert response.status_code == status, response.text
    assert save.called is (status == 200)


def test_a_cued_xtts_line_in_a_mixed_chapter_sends_the_plain_words(tmp_path):
    from app.domain import chunk_groups
    from tts_engines.tts_mixed import handler

    row = {"id": "s1", "text_content": "Hi.", "performance_data": {"kind": "narration", "performance": {"delivery": {"volume": "whisper"}}}}
    with patch.object(chunk_groups, "resolve_profile_engine", return_value="xtts"):
        (group,) = chunk_groups.rows_as_groups([row], "Voice")
    with patch.object(handler, "update_segment"), patch.object(handler, "get_speaker_settings", return_value={}), \
         patch.object(handler, "get_voice_profile_dir", return_value=tmp_path), \
         patch.object(handler, "generate_via_bridge", return_value=0) as bridge, \
         patch.object(handler, "_is_valid_segment_artifact", return_value=True), \
         patch.object(handler, "update_segments_bulk"):
        handler.render_one_group(group, tmp_path, lambda _: None, lambda: False, "job", False)
    assert bridge.call_args.kwargs["text"] == "Hi."
    assert "script" not in bridge.call_args.kwargs
