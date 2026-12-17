"""SDK 1.4: the two host reads a cloud engine with per-voice settings needs.

Voxtral reaches the host only through the plugin context. These pin the two
pieces the context lacked: a scoped read of one host setting, and the voice
inputs the bridge helper already accepts but the context did not forward.
"""
from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

from studio_plugin_sdk import SDK_VERSION, StudioPluginContext


def _ctx() -> StudioPluginContext:
    return StudioPluginContext(engine_id="voxtral")


def test_get_setting_returns_the_named_host_setting():
    with patch("app.db.state.get_settings", return_value={"mistral_api_key": "k", "other": 1}):
        assert _ctx().get_setting("mistral_api_key") == "k"


def test_get_setting_falls_back_to_default_when_absent():
    with patch("app.db.state.get_settings", return_value={}):
        assert _ctx().get_setting("voxtral_model") is None
        assert _ctx().get_setting("voxtral_model", "m") == "m"


def test_get_setting_hands_back_a_copy_of_mutable_values():
    enabled = {"voxtral": True}
    with patch("app.db.state.get_settings", return_value={"enabled_plugins": enabled}):
        got = _ctx().get_setting("enabled_plugins")
    got["voxtral"] = False
    assert enabled == {"voxtral": True}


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


def test_sdk_version_is_1_4():
    assert SDK_VERSION == "1.4"
