"""Voxtral verification must not depend on any voice from the user's library."""
from __future__ import annotations

import base64
from pathlib import Path
from unittest.mock import patch

import pytest

from tts_engines.tts_voxtral.plugin.server.engine import VoxtralPlugin

_ASSETS = Path(__file__).resolve().parents[1] / "assets"
_WAV_BYTES = b"RIFF\x24\x00\x00\x00WAVEfmt "


class _Response:
    status_code = 200
    content = _WAV_BYTES
    headers = {"content-type": "audio/wav"}
    text = ""

    def json(self):
        raise ValueError("not json")


class _Client:
    """Stands in for httpx.Client, the Mistral HTTP boundary."""

    calls: list = []

    def __init__(self, *args, **kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def post(self, *args, **kwargs):
        type(self).calls.append(kwargs)
        return _Response()


@pytest.fixture
def clean_verify_output():
    out = _ASSETS / "test_output.wav"
    existed = out.exists()
    yield
    if not existed:
        out.unlink(missing_ok=True)


def test_run_test_sends_the_shipped_sample_to_mistral(clean_verify_output):
    shipped = _ASSETS / "sample.mp3"
    assert shipped.is_file()
    _Client.calls = []

    with patch("tts_engines.tts_voxtral.plugin.core.implementation.httpx.Client", _Client):
        result = VoxtralPlugin().run_test(settings={"mistral_api_key": "test-key"})

    assert result.ok is True, result.message
    assert len(_Client.calls) == 1
    sent = _Client.calls[0]["json"]["ref_audio"]
    assert base64.b64decode(sent) == shipped.read_bytes()
