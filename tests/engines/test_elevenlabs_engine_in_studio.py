"""The ElevenLabs plugin inside Studio: it loads, verifies with only a key, and a chosen voice reaches synthesis."""

from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import wave
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

from app.engines.behavior import has_behavior
from app.engines.bridge_utils import extract_synthesis_settings
from app.tts_server.health import build_engine_detail, engine_status
from app.tts_server.plugin_loader import discover_plugins
from app.tts_server.verification import verify_plugin

PLUGINS_DIR = Path(__file__).resolve().parents[2] / "tts_engines"
KEY = "sk_studio_test_key"
VOICE = "premadeVoice0001"


@pytest.fixture(scope="module")
def mp3_bytes(tmp_path_factory) -> bytes:
    if shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg is required: the engine converts ElevenLabs MP3 to WAV with it")
    out = tmp_path_factory.mktemp("mp3") / "tone.mp3"
    subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", str(out)], check=True, capture_output=True)
    return out.read_bytes()


@pytest.fixture
def plugin():
    found = [p for p in discover_plugins(PLUGINS_DIR) if p.engine_id == "elevenlabs"]
    assert found, "elevenlabs was not discovered by the plugin loader"
    return found[0]


@pytest.fixture
def fake_elevenlabs(monkeypatch, mp3_bytes):
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        path = request.url.path
        if path == "/v1/user/subscription":
            return httpx.Response(200, json={"tier": "free", "character_count": 10, "character_limit": 10000})
        if path == "/v1/models":
            return httpx.Response(200, json=[])
        if path == "/v2/voices":
            return httpx.Response(200, json={"voices": [{"voice_id": VOICE, "name": "Rachel", "category": "premade"}], "has_more": False})
        return httpx.Response(200, content=mp3_bytes, headers={"content-type": "audio/mpeg"})

    real = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda *a, **kw: real(*a, **{**kw, "transport": httpx.MockTransport(handler)}))
    return requests


@pytest.fixture(autouse=True)
def _clean_test_output():
    out = PLUGINS_DIR / "tts_elevenlabs" / "assets" / "test_output.wav"
    existed = out.exists()
    yield
    if not existed:
        out.unlink(missing_ok=True)


def test_the_engine_loads_and_declares_what_makes_it_a_cloud_stock_voice_engine(plugin):
    manifest = plugin.manifest
    assert plugin.load_error is None
    assert manifest["cloud"] is True and manifest["local"] is False and manifest["network"] is True
    assert manifest["capabilities"] == ["synthesis", "preview"]
    assert manifest["distribution"]["git_url"] == "https://github.com/senigami/studio-tts-elevenlabs.git"
    assert has_behavior("elevenlabs", "voice_asset_id") and has_behavior("elevenlabs", "stock_voices")
    assert [r["name"] for r in manifest["behavior"]["required_settings"]] == ["elevenlabs_api_key"]


def test_it_must_not_claim_a_rendering_feature_that_would_borrow_another_engines_handler(plugin):
    # `standard_rendering` makes the job registry hand this engine's chapters to
    # whichever plugin registered the shared "standard" kind handler.
    assert not has_behavior("elevenlabs", "standard_rendering")
    assert "worker_logic" not in plugin.manifest


def test_the_engines_page_shows_it_needing_a_key_then_needing_verification(plugin):
    assert engine_status(plugin, current_settings={}) == "needs_setup"
    assert engine_status(plugin, current_settings={"elevenlabs_api_key": KEY}) == "unverified"
    detail = build_engine_detail(plugin, {"elevenlabs_api_key": KEY})
    assert detail["current_settings"]["elevenlabs_api_key"] == "***"


def test_verify_needs_only_the_api_key(plugin, fake_elevenlabs):
    with patch("app.tts_server.settings_store.load_settings", return_value={"elevenlabs_api_key": KEY}), \
         patch("app.tts_server.settings_store.save_state"), \
         patch("app.tts_server.settings_store.calculate_verification_metadata", return_value={}):
        result = verify_plugin(plugin)

    assert result.ok, result.error
    assert {r.url.path for r in fake_elevenlabs} == {"/v2/voices", f"/v1/text-to-speech/{VOICE}"}
    assert all(r.headers["xi-api-key"] == KEY for r in fake_elevenlabs)


def test_verify_without_a_key_says_so_and_calls_nothing(plugin, fake_elevenlabs):
    with patch("app.tts_server.settings_store.load_settings", return_value={}):
        result = verify_plugin(plugin)

    assert not result.ok and "API key" in result.error
    assert fake_elevenlabs == []


def test_a_voice_chosen_in_voice_lab_reaches_the_elevenlabs_request(plugin, fake_elevenlabs, tmp_path):
    from app.tts_server.server import app
    from httpx import ASGITransport, AsyncClient

    # What the bridge forwards for a profile whose voice asset id the picker saved.
    settings = extract_synthesis_settings({"engine_id": "elevenlabs", "voice_asset_id": "chosenVoice9999", "model": "eleven_flash_v2_5", "unrelated": 1})
    assert settings == {"voice_asset_id": "chosenVoice9999", "model": "eleven_flash_v2_5"}

    plugin.verified = True
    out = tmp_path / "chapter.wav"

    async def _post():
        # The in-process ASGI client must not be the mocked ElevenLabs one.
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.server.load_settings", return_value={"elevenlabs_api_key": KEY}):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as client:
                return await client.post("/synthesize", json={"engine_id": "elevenlabs", "text": "Hello.", "output_path": str(out), "settings": settings})

    resp = asyncio.run(_post())

    assert resp.status_code == 200, resp.text
    (call,) = [r for r in fake_elevenlabs if r.url.path.startswith("/v1/text-to-speech/")]
    assert call.url.path == "/v1/text-to-speech/chosenVoice9999"
    assert json.loads(call.content)["model_id"] == "eleven_flash_v2_5"
    with wave.open(str(out), "rb") as w:
        assert w.getnframes() > 0
