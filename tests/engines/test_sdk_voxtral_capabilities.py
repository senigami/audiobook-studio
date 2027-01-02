"""SDK 1.4: the two host reads a cloud engine with per-voice settings needs.

Voxtral reaches the host only through the plugin context. These pin the two
pieces the context lacked: a scoped read of one host setting, and the voice
inputs the bridge helper already accepts but the context did not forward.
"""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

import pytest

from studio_plugin_sdk import SDK_VERSION, StudioPluginContext


@pytest.fixture(autouse=True)
def _two_cloud_plugins(tmp_path, monkeypatch):
    """Two installed cloud plugins, each declaring only its own key; they install from their own repos now."""
    plugins = {
        "tts_voxtral": (
            {"behavior": {"required_settings": [{"name": "mistral_api_key"}], "setting_aliases": {"voxtral_model": "model"}}},
            {"properties": {"mistral_api_key": {}}},
        ),
        "tts_elevenlabs": (
            {"behavior": {"required_settings": [{"name": "elevenlabs_api_key"}]}},
            {"properties": {"elevenlabs_api_key": {}}},
        ),
    }
    for folder, (manifest, schema) in plugins.items():
        (tmp_path / folder).mkdir()
        (tmp_path / folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        (tmp_path / folder / "settings_schema.json").write_text(json.dumps(schema), encoding="utf-8")
    monkeypatch.setattr("app.core.config.PLUGINS_DIR", tmp_path)


def _ctx() -> StudioPluginContext:
    return StudioPluginContext(engine_id="voxtral")


HOST = {
    "mistral_api_key": "k",
    "voxtral_model": "voxtral-x",
    "elevenlabs_api_key": "SECRET",
    "enabled_plugins": {"voxtral": True},
    "unrelated": 1,
}


def _read(name, default=None, engine="voxtral"):
    with patch("app.db.state.get_settings", return_value=HOST):
        return StudioPluginContext(engine_id=engine).get_setting(name, default)


def test_get_setting_returns_the_plugins_own_declared_settings():
    assert _read("mistral_api_key") == "k"
    assert _read("voxtral_model") == "voxtral-x"  # an alias the manifest declares


def test_get_setting_refuses_another_plugins_secret():
    assert _read("elevenlabs_api_key") is None
    assert _read("elevenlabs_api_key", "fallback") == "fallback"


def test_get_setting_refuses_undeclared_host_settings():
    assert _read("unrelated") is None


def test_each_plugin_sees_its_own_names_only():
    assert _read("elevenlabs_api_key", engine="elevenlabs") == "SECRET"
    assert _read("mistral_api_key", engine="elevenlabs") is None


def test_get_setting_allows_the_enabled_flag_allowlist_as_a_copy():
    got = _read("enabled_plugins")
    got["voxtral"] = False
    assert HOST["enabled_plugins"] == {"voxtral": True}


def test_get_setting_with_unknown_engine_returns_default():
    assert _read("mistral_api_key", "d", engine="nosuchengine") == "d"


def test_generate_via_bridge_forwards_the_voice_inputs():
    with patch("app.jobs.handlers.bridge_helpers.generate_via_bridge", return_value=0) as m:
        rc = _ctx().generate_via_bridge(
            "voxtral",
            "Hello",
            Path("/tmp/out.wav"),
            profile_name="VoiceA",
            voice_profile_dir=Path("/voices/VoiceA"),
            voice_asset_id="vid",
            reference_sample="ref.wav",
            model="voxtral-mini",
        )
    assert rc == 0
    kwargs = m.call_args.kwargs
    assert kwargs["voice_profile_dir"] == Path("/voices/VoiceA")
    assert kwargs["voice_asset_id"] == "vid"
    assert kwargs["reference_sample"] == "ref.wav"
    assert kwargs["model"] == "voxtral-mini"


def test_sdk_version_is_1_7():
    """1.4 added ctx.get_setting; 1.5 (PL-5) dropped two unused
    VoiceEngineAdapter members; 1.6 (#648) added ctx.subprocess_env; 1.7 added test_output_path and dropped the
    uncallable ctx.run_voice_job. All minor: an engine written for an earlier 1.x minor keeps loading."""
    assert SDK_VERSION == "1.8"
