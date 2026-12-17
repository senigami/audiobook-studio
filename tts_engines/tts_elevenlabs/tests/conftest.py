"""Shared fixtures for the ElevenLabs plugin tests.

HTTP is faked at the httpx transport (the network boundary); ffmpeg is the real
binary, so the WAV the tests inspect is the WAV the engine really writes.
"""

from __future__ import annotations

import shutil
import subprocess

import httpx
import pytest

from elevenlabs_test_fakes import FakeElevenLabs
from tts_engines.tts_elevenlabs.plugin.core import implementation as impl


@pytest.fixture(autouse=True)
def _fresh_model_cache():
    impl.forget_models()
    yield
    impl.forget_models()


@pytest.fixture(scope="session")
def mp3_bytes(tmp_path_factory) -> bytes:
    if shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg is required: the engine converts ElevenLabs MP3 to WAV with it")
    out = tmp_path_factory.mktemp("mp3") / "tone.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "44100", str(out)],
        check=True,
        capture_output=True,
    )
    return out.read_bytes()


@pytest.fixture
def api(monkeypatch) -> FakeElevenLabs:
    fake = FakeElevenLabs()
    real_client = httpx.Client

    def client_with_transport(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(fake)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", client_with_transport)
    return fake
