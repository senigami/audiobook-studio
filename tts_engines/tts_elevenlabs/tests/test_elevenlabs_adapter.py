"""The Studio-side adapter satisfies the SDK protocol without any host import."""

from __future__ import annotations

import pytest

from studio_plugin_sdk import EngineManifestModel, EngineRequestError, VoiceEngineAdapter
from tts_engines.tts_elevenlabs.plugin.studio.app_adapter import ElevenLabsVoiceEngine


@pytest.fixture
def adapter() -> ElevenLabsVoiceEngine:
    return ElevenLabsVoiceEngine(manifest=EngineManifestModel(engine_id="elevenlabs", display_name="ElevenLabs", phase="built-in", module_path="interface"))


def test_it_satisfies_the_protocol_structurally(adapter):
    assert isinstance(adapter, VoiceEngineAdapter)


def test_requests_for_another_engine_are_refused(adapter):
    with pytest.raises(EngineRequestError, match="different engine"):
        adapter.validate_request({"engine_id": "xtts", "voice_profile_id": "a", "script_text": "x"})


def test_a_request_needs_a_voice_profile_and_text(adapter):
    with pytest.raises(EngineRequestError, match="voice_profile_id"):
        adapter.validate_request({"script_text": "x"})
    with pytest.raises(EngineRequestError, match="script_text"):
        adapter.validate_request({"voice_profile_id": "a"})
    adapter.validate_request({"voice_profile_id": "a", "script_text": "x"})


def test_synthesis_goes_through_the_bridge_not_the_adapter(adapter):
    with pytest.raises(NotImplementedError, match="VoiceBridge"):
        adapter.synthesize({})
    with pytest.raises(NotImplementedError, match="VoiceBridge"):
        adapter.preview({})


def test_health_reports_the_schema_and_declares_no_secret_value(adapter):
    health = adapter.describe_health()
    assert health.engine_id == "elevenlabs"
    schema = adapter.settings_schema()
    assert schema["properties"]["elevenlabs_api_key"]["secret"] is True
