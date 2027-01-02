"""Refreshing plugins must not shut down an engine that is rendering."""

from __future__ import annotations

import asyncio
import threading
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from httpx import ASGITransport, AsyncClient

from app.engines.voice.sdk import TTSResult
from tests.tts_server.test_server_concurrency import _NoopHooks, _make_verified_plugin


def test_server_refresh_is_refused_while_a_synthesis_is_running(tmp_path):
    from app.tts_server.server import app

    entered = threading.Event()
    release = threading.Event()

    class _BlockingEngine:
        shutdown = MagicMock()

        def check_env(self): return True, "OK"
        def hooks(self): return _NoopHooks()
        def check_request(self, req): return True, "OK"

        def synthesize(self, req):
            entered.set()
            release.wait(30)
            return TTSResult(ok=True, output_path=req.output_path, duration_sec=1.0)

        def check_output(self, req, result): return True, "OK"

    plugin = _make_verified_plugin("busy", _BlockingEngine(), tmp_path / "tts_busy")

    async def _run():
        loop = asyncio.get_running_loop()
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.server.load_settings", return_value={}), \
             patch("app.tts_server.server._engine_readiness_status", return_value="ready"), \
             patch("app.tts_server.server.load_plugins") as mock_load:
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as client:
                render = asyncio.create_task(client.post(
                    "/synthesize",
                    json={"engine_id": "busy", "text": "Hi", "output_path": str(tmp_path / "o.wav")},
                ))
                try:
                    assert await loop.run_in_executor(None, entered.wait, 10)
                    refused = await client.post("/plugins/refresh")
                    shutdown_calls_while_busy = _BlockingEngine.shutdown.call_count
                    loads_while_busy = mock_load.call_count
                finally:
                    release.set()
                rendered = await render
                allowed = await client.post("/plugins/refresh")
        return refused, shutdown_calls_while_busy, loads_while_busy, rendered, allowed, mock_load

    refused, shutdowns, loads, rendered, allowed, mock_load = asyncio.run(_run())

    assert refused.status_code == 409
    assert "render" in refused.json()["detail"].lower()
    assert shutdowns == 0, "a rendering engine must not be shut down by a refresh"
    assert loads == 0, "the old plugins must stay loaded"
    assert rendered.status_code == 200
    assert allowed.status_code == 200


def test_studio_refresh_is_refused_while_a_job_is_active(clean_db, client):
    bridge = MagicMock()
    running = SimpleNamespace(status="running")
    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge), \
         patch("app.api.routers.engines_plugins.get_jobs", return_value={"j1": running}):
        response = client.post("/api/engines/refresh")

    assert response.status_code == 409
    assert "render" in response.json()["message"].lower()
    bridge.refresh_plugins.assert_not_called()


def test_studio_refresh_is_allowed_with_only_queued_jobs(clean_db, client):
    bridge = MagicMock()
    jobs = {"j1": SimpleNamespace(status="queued"), "j2": SimpleNamespace(status="waiting_for_resources")}
    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge), \
         patch("app.api.routers.engines_plugins.get_jobs", return_value=jobs):
        response = client.post("/api/engines/refresh")

    assert response.status_code != 409
    bridge.refresh_plugins.assert_called_once()


def test_studio_refresh_passes_the_server_refusal_through(clean_db, client):
    from app.engines.tts_client import TtsServerResponseError

    bridge = MagicMock()
    bridge.refresh_plugins.side_effect = TtsServerResponseError("busy", status_code=409)
    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge), \
         patch("app.api.routers.engines_plugins.get_jobs", return_value={}):
        response = client.post("/api/engines/refresh")

    assert response.status_code == 409
    assert "render" in response.json()["message"].lower()


def test_server_refresh_is_refused_while_an_engine_is_being_updated(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app.tts_server import server

    plugin = _make_verified_plugin("busy", MagicMock(), tmp_path / "tts_busy")
    monkeypatch.setattr(server, "_plugins", [plugin])
    monkeypatch.setattr(server, "_plugins_dir", tmp_path)
    monkeypatch.setattr(server, "_update_slots", {})
    client = TestClient(server.app)

    old, _others = server.take_plugin_for_update("busy")
    refused = client.post("/plugins/refresh")
    server.put_plugin_back(old, plugin)

    assert refused.status_code == 409
    assert "update" in refused.json()["detail"]
    assert server._plugins == [plugin]
    assert client.post("/plugins/refresh").status_code == 200
