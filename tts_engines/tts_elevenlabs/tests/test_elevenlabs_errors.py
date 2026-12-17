"""E4: account errors read in plain words with the server's own text, and the key never leaks."""

from __future__ import annotations

import logging
from pathlib import Path

import httpx
import pytest
from elevenlabs_test_fakes import SECRET_KEY

from studio_plugin_sdk import TTSRequest
from tts_engines.tts_elevenlabs.plugin.core.implementation import ElevenLabsError, list_voices
from tts_engines.tts_elevenlabs.plugin.server.engine import ElevenLabsPlugin

VOICE = "21m00Tcm4TlvDq8ikWAM"

CASES = [
    (401, {"detail": {"status": "invalid_api_key", "message": "Invalid API key"}}, "did not accept the API key", "Invalid API key"),
    (402, {"detail": {"status": "payment_required", "message": "Upgrade your plan"}}, "character limit", "Upgrade your plan"),
    (401, {"detail": {"status": "quota_exceeded", "message": "You have 0 characters remaining"}}, "character limit", "0 characters remaining"),
    (429, {"detail": {"status": "too_many_concurrent_requests", "message": "Too many requests"}}, "rate limiting", "Too many requests"),
    (401, {"detail": {"status": "missing_permissions", "message": "The key is missing the permission voices_read"}}, "lacks a permission", "voices_read"),
]


def _req(tmp_path: Path) -> TTSRequest:
    return TTSRequest(
        text="Hello.",
        output_path=str(tmp_path / "out.wav"),
        settings={"elevenlabs_api_key": SECRET_KEY, "voice_asset_id": VOICE},
    )


@pytest.mark.parametrize("status,payload,plain,server_text", CASES)
def test_synthesis_errors_are_plain_and_keep_the_server_text(api, tmp_path, caplog, status, payload, plain, server_text):
    api.handler = lambda r: httpx.Response(status, json=payload)

    with caplog.at_level(logging.DEBUG):
        result = ElevenLabsPlugin().synthesize(_req(tmp_path))

    assert not result.ok
    assert plain in result.error
    assert server_text in result.error
    assert SECRET_KEY not in result.error
    assert SECRET_KEY not in caplog.text
    assert len(api.requests) == 1


@pytest.mark.parametrize("status,payload,plain,server_text", CASES)
def test_verify_errors_are_plain_and_keep_the_server_text(api, tmp_path, caplog, status, payload, plain, server_text):
    api.handler = lambda r: httpx.Response(status, json=payload)

    with caplog.at_level(logging.DEBUG):
        result = ElevenLabsPlugin().verify(_req(tmp_path))

    assert not result.ok
    assert plain in result.message and server_text in result.message
    assert SECRET_KEY not in result.message
    assert SECRET_KEY not in caplog.text


@pytest.mark.parametrize("status,payload,plain,server_text", CASES)
def test_run_test_errors_are_plain_and_keep_the_server_text(api, caplog, status, payload, plain, server_text):
    api.handler = lambda r: httpx.Response(status, json=payload)

    with caplog.at_level(logging.DEBUG):
        result = ElevenLabsPlugin().run_test(settings={"elevenlabs_api_key": SECRET_KEY})

    assert not result.ok
    assert plain in result.message and server_text in result.message
    assert SECRET_KEY not in result.message
    assert SECRET_KEY not in caplog.text


def test_a_server_message_that_echoes_the_key_is_masked(api, tmp_path):
    api.handler = lambda r: httpx.Response(401, json={"detail": {"status": "invalid_api_key", "message": f"Key {SECRET_KEY} is bad"}})

    result = ElevenLabsPlugin().synthesize(_req(tmp_path))

    assert SECRET_KEY not in result.error
    assert "is bad" in result.error


def test_a_network_failure_is_plain_and_does_not_leak_the_key(api, tmp_path):
    def boom(request):
        raise httpx.ConnectError(f"cannot connect for {SECRET_KEY}")

    api.handler = boom

    result = ElevenLabsPlugin().synthesize(_req(tmp_path))

    assert not result.ok
    assert "Could not reach ElevenLabs" in result.error
    assert SECRET_KEY not in result.error


def test_an_error_without_a_json_body_still_shows_the_server_text(api, tmp_path):
    api.handler = lambda r: httpx.Response(502, text="Bad gateway from upstream")

    result = ElevenLabsPlugin().synthesize(_req(tmp_path))

    assert "Bad gateway from upstream" in result.error


def test_listing_voices_with_a_bad_key_raises_a_plain_error(api):
    api.handler = lambda r: httpx.Response(401, json={"detail": {"status": "invalid_api_key", "message": "Invalid API key"}})

    with pytest.raises(ElevenLabsError) as excinfo:
        list_voices(SECRET_KEY)

    assert "did not accept the API key" in str(excinfo.value)
    assert SECRET_KEY not in str(excinfo.value)
