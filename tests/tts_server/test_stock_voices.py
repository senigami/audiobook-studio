"""GET /engines/{id}/voices: an engine that declares ``stock_voices`` lists its voices; others get a clear 404."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from unittest.mock import patch

import pytest

from tests.tts_server.test_server_concurrency import _make_verified_plugin

SECRET = "sk_server_secret_value"


class _VoiceEngine:
    def __init__(self, result=None, raises=None):
        self.result = result
        self.raises = raises
        self.settings_seen = None

    def list_voices(self, settings):
        self.settings_seen = settings
        if self.raises:
            raise self.raises
        return self.result


def _get(tmp_path: Path, engine, *, features=("stock_voices",), settings=None):
    from app.tts_server.server import app
    from httpx import ASGITransport, AsyncClient

    plugin = _make_verified_plugin("voicey", engine, tmp_path / "tts_voicey")
    plugin.manifest = {"engine_id": "voicey", "behavior": {"features": list(features)}}

    async def _run():
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.server.load_settings", return_value=settings or {}):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as client:
                return await client.get("/engines/voicey/voices")

    return asyncio.run(_run())


def test_an_engine_declaring_stock_voices_lists_them_with_its_own_settings(tmp_path):
    engine = _VoiceEngine(result=[
        {"id": "v1", "name": "Rachel", "labels": {"accent": "american"}, "preview_url": "https://x/p.mp3", "category": "premade", "extra": "dropped"},
    ])

    resp = _get(tmp_path, engine, settings={"elevenlabs_api_key": SECRET})

    assert resp.status_code == 200
    assert resp.json() == {
        "engine_id": "voicey",
        "voices": [{"id": "v1", "name": "Rachel", "labels": {"accent": "american"}, "preview_url": "https://x/p.mp3", "category": "premade"}],
    }
    assert engine.settings_seen == {"elevenlabs_api_key": SECRET}


def test_an_engine_without_the_feature_gets_a_clear_404_and_is_never_asked(tmp_path):
    engine = _VoiceEngine(result=[{"id": "v1", "name": "x"}])

    resp = _get(tmp_path, engine, features=("voice_asset_id",))

    assert resp.status_code == 404
    assert "does not offer stock voices" in resp.json()["detail"]
    assert engine.settings_seen is None


def test_a_declaring_engine_without_the_method_is_a_404_too(tmp_path):
    class _Bare:
        pass

    assert _get(tmp_path, _Bare()).status_code == 404


def test_a_failing_engine_gives_a_fixed_message_and_logs_the_detail(tmp_path, caplog):
    engine = _VoiceEngine(raises=RuntimeError(f"upstream said no for {SECRET}"))

    with caplog.at_level(logging.ERROR, logger="app.tts_server"):
        resp = _get(tmp_path, engine)

    assert resp.status_code == 502
    detail = resp.json()["detail"]
    assert detail["code"] == "voices_unavailable"
    assert SECRET not in resp.text and "upstream" not in resp.text
    assert any(detail["correlation_id"] in r.getMessage() for r in caplog.records)


def test_voices_without_an_id_are_dropped(tmp_path):
    resp = _get(tmp_path, _VoiceEngine(result=[{"name": "no id"}, {"id": "ok", "name": "Fine"}, "junk"]))

    assert [v["id"] for v in resp.json()["voices"]] == ["ok"]


def test_an_unknown_engine_is_a_404(tmp_path):
    from app.tts_server.server import app
    from httpx import ASGITransport, AsyncClient

    async def _run():
        with patch("app.tts_server.server._plugins", []):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as client:
                return await client.get("/engines/nope/voices")

    assert asyncio.run(_run()).status_code == 404


def test_the_loader_checks_the_list_voices_signature():
    from app.tts_server.plugin_loader import PluginLoadError, _validate_engine_signatures
    from studio_plugin_sdk import StudioTTSEngine

    class _Base(StudioTTSEngine):
        def info(self): return {}
        def check_env(self): return True, "OK"
        def check_request(self, req): return True, "OK"
        def synthesize(self, req): ...
        def settings_schema(self): return {}

    class _Good(_Base):
        def list_voices(self, settings): return []

    class _Bad(_Base):
        def list_voices(self): return []

    _validate_engine_signatures(_Good, "Good", "tts_good")
    with pytest.raises(PluginLoadError, match="list_voices"):
        _validate_engine_signatures(_Bad, "Bad", "tts_bad")


def test_a_failed_listing_never_logs_the_engines_text_or_a_traceback(tmp_path, caplog):
    class VendorError(RuntimeError):
        response = type("Response", (), {"status_code": 401})()

    with caplog.at_level(logging.DEBUG):
        resp = _get(tmp_path, _VoiceEngine(raises=VendorError(f"bad key {SECRET}")))

    assert resp.status_code == 502
    assert SECRET not in caplog.text and "Traceback" not in caplog.text
    logged = next(r.getMessage() for r in caplog.records if resp.json()["detail"]["correlation_id"] in r.getMessage())
    assert "VendorError" in logged and "401" in logged


def test_a_crashing_settings_check_never_logs_the_engines_text_or_a_traceback(tmp_path, caplog):
    from app.tts_server.health import engine_status

    class _Crashing:
        def check_env(self):
            raise RuntimeError(f"bad key {SECRET}")

    plugin = _make_verified_plugin("voicey", _Crashing(), tmp_path / "tts_voicey")

    with caplog.at_level(logging.DEBUG):
        assert engine_status(plugin) == "needs_setup"

    assert "RuntimeError" in caplog.text
    assert SECRET not in caplog.text and "Traceback" not in caplog.text
