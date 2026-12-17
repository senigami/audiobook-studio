"""E1/E3/E5 plugin side: key-only verify, a test that needs no sample file, and the stock voice list."""

from __future__ import annotations

import wave
from pathlib import Path

import httpx
import pytest
from elevenlabs_test_fakes import SECRET_KEY, audio_response, plugin_dir

from studio_plugin_sdk import TTSRequest
from tts_engines.tts_elevenlabs.plugin.core.implementation import ElevenLabsError, list_voices
from tts_engines.tts_elevenlabs.plugin.server.engine import ElevenLabsPlugin

SUBSCRIPTION = {"tier": "free", "character_count": 2500, "character_limit": 10000, "status": "free"}


def _voices_page(voices, *, has_more=False, token=None):
    return {"voices": voices, "has_more": has_more, "next_page_token": token, "total_count": len(voices)}


def _voice(voice_id, name, category="premade", **labels):
    return {"voice_id": voice_id, "name": name, "category": category, "labels": labels,
            "preview_url": f"https://cdn.example/{voice_id}.mp3", "description": "ignored"}


@pytest.fixture
def clean_test_output():
    out = plugin_dir() / "assets" / "test_output.wav"
    existed = out.exists()
    yield out
    if not existed and out.exists():
        out.unlink()


def test_check_env_needs_only_the_key():
    plugin = ElevenLabsPlugin()
    assert plugin.check_env(settings={"elevenlabs_api_key": SECRET_KEY}) == (True, "OK")
    ok, message = plugin.check_env(settings={})
    assert not ok and "API key" in message


def test_an_environment_variable_is_not_a_key(monkeypatch, api):
    monkeypatch.setenv("ELEVENLABS_API_KEY", SECRET_KEY)

    ok, _ = ElevenLabsPlugin().check_env(settings={})
    result = ElevenLabsPlugin().run_test(settings={})

    assert not ok and not result.ok
    assert api.requests == []


def test_verify_reports_remaining_characters_with_only_a_key(api, tmp_path):
    api.handler = lambda r: httpx.Response(200, json=SUBSCRIPTION) if r.url.path == "/v1/user/subscription" else httpx.Response(404)

    result = ElevenLabsPlugin().verify(TTSRequest(text="x", output_path="x.wav", settings={"elevenlabs_api_key": SECRET_KEY}))

    assert result.ok
    assert "7,500" in result.message
    assert result.details["characters_remaining"] == 7500
    assert api.to("GET", "/v1/user/subscription")[0].headers["xi-api-key"] == SECRET_KEY
    assert api.to("POST", "/v1/text-to-speech") == []


def test_verify_without_a_key_makes_no_request(api):
    result = ElevenLabsPlugin().verify(TTSRequest(text="x", output_path="x.wav", settings={}))

    assert not result.ok and "API key" in result.message
    assert api.requests == []


def test_verify_remembers_the_models_the_key_can_use(api):
    def handler(request):
        if request.url.path == "/v1/user/subscription":
            return httpx.Response(200, json=SUBSCRIPTION)
        return httpx.Response(200, json=[
            {"model_id": "eleven_multilingual_v2", "name": "Multilingual v2", "can_do_text_to_speech": True, "maximum_text_length_per_request": 10000},
            {"model_id": "eleven_english_sts_v2", "name": "STS", "can_do_text_to_speech": False},
            {"model_id": "eleven_flash_v2_5", "name": "Flash v2.5", "can_do_text_to_speech": True, "maximum_text_length_per_request": 40000},
        ])

    api.handler = handler
    plugin = ElevenLabsPlugin()
    before = plugin.settings_schema()["properties"]["model"]["enum"]

    assert plugin.verify(TTSRequest(text="x", output_path="x.wav", settings={"elevenlabs_api_key": SECRET_KEY})).ok

    after = plugin.settings_schema()["properties"]["model"]["enum"]
    assert after == ["eleven_multilingual_v2", "eleven_flash_v2_5"]
    assert "eleven_multilingual_v2" in before


def test_a_failing_model_list_does_not_fail_verify(api):
    api.handler = lambda r: httpx.Response(200, json=SUBSCRIPTION) if r.url.path == "/v1/user/subscription" else httpx.Response(500, text="down")

    assert ElevenLabsPlugin().verify(TTSRequest(text="x", output_path="x.wav", settings={"elevenlabs_api_key": SECRET_KEY})).ok


def test_run_test_uses_the_first_premade_voice_and_needs_no_sample_file(api, mp3_bytes, clean_test_output):
    def handler(request):
        if request.url.path == "/v2/voices":
            return httpx.Response(200, json=_voices_page([_voice("clonedVoice0001", "Mine", category="cloned"), _voice("premadeVoice0001", "Rachel"), _voice("premadeVoice0002", "Adam")]))
        return audio_response(mp3_bytes)

    api.handler = handler
    assert not [p for p in (plugin_dir() / "assets").glob("*") if p.suffix in {".wav", ".mp3"} and p.name != "test_output.wav"]

    result = ElevenLabsPlugin().run_test(settings={"elevenlabs_api_key": SECRET_KEY})

    assert result.ok, result.message
    (call,) = api.to("POST", "/v1/text-to-speech/premadeVoice0001")
    assert call.headers["xi-api-key"] == SECRET_KEY
    with wave.open(str(clean_test_output), "rb") as w:
        assert w.getnframes() > 0


def test_run_test_without_a_key_makes_no_request(api):
    result = ElevenLabsPlugin().run_test(settings={})

    assert not result.ok and "API key" in result.message
    assert api.requests == []


def test_run_test_says_so_when_the_account_has_no_voices(api):
    api.handler = lambda r: httpx.Response(200, json=_voices_page([]))

    result = ElevenLabsPlugin().run_test(settings={"elevenlabs_api_key": SECRET_KEY})

    assert not result.ok and "no voices" in result.message.lower()


def test_list_voices_follows_pages_and_keeps_only_the_picker_fields(api):
    pages = {
        None: _voices_page([_voice("v1aaaaaaaaaaaaaaaaaa", "Rachel", accent="american", gender="female")], has_more=True, token="tok2"),
        "tok2": _voices_page([_voice("v2bbbbbbbbbbbbbbbbbb", "Adam", category="cloned")], has_more=False),
    }

    def handler(request):
        assert request.url.params["page_size"] == "100"
        return httpx.Response(200, json=pages[request.url.params.get("next_page_token")])

    api.handler = handler

    voices = list_voices(SECRET_KEY)

    assert voices == [
        {"id": "v1aaaaaaaaaaaaaaaaaa", "name": "Rachel", "labels": {"accent": "american", "gender": "female"},
         "preview_url": "https://cdn.example/v1aaaaaaaaaaaaaaaaaa.mp3", "category": "premade"},
        {"id": "v2bbbbbbbbbbbbbbbbbb", "name": "Adam", "labels": {},
         "preview_url": "https://cdn.example/v2bbbbbbbbbbbbbbbbbb.mp3", "category": "cloned"},
    ]
    assert len(api.requests) == 2


def test_list_voices_stops_if_the_server_keeps_claiming_more_pages(api):
    api.handler = lambda r: httpx.Response(200, json=_voices_page([_voice("v1aaaaaaaaaaaaaaaaaa", "A")], has_more=True, token="again"))

    assert len(list_voices(SECRET_KEY)) <= 20


def test_the_plugin_lists_stock_voices(api):
    api.handler = lambda r: httpx.Response(200, json=_voices_page([_voice("v1aaaaaaaaaaaaaaaaaa", "Rachel")]))

    voices = ElevenLabsPlugin().list_voices({"elevenlabs_api_key": SECRET_KEY})

    assert [v["name"] for v in voices] == ["Rachel"]


def test_listing_voices_without_a_key_raises_a_plain_error(api):
    with pytest.raises(ElevenLabsError, match="API key"):
        ElevenLabsPlugin().list_voices({})
    assert api.requests == []
