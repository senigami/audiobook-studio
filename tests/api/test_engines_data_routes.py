"""Route tests for DELETE /api/engines/{id}?delete_data and GET /api/engines/{id}/data-size."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.api.web import app


def test_delete_engine_passes_delete_data_through_bridge() -> None:
    bridge = MagicMock()
    bridge.remove_plugin.return_value = {
        "ok": True,
        "data_deleted": True,
        "data_errors": [],
    }
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        client = TestClient(app)
        resp = client.delete("/api/engines/xtts?delete_data=true")

    assert resp.status_code == 200
    assert resp.json()["data_deleted"] is True
    bridge.remove_plugin.assert_called_once_with("xtts", delete_data=True)


def test_delete_engine_defaults_delete_data_false() -> None:
    bridge = MagicMock()
    bridge.remove_plugin.return_value = {
        "ok": True,
        "data_deleted": False,
        "data_errors": [],
    }
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        client = TestClient(app)
        resp = client.delete("/api/engines/xtts")

    assert resp.status_code == 200
    bridge.remove_plugin.assert_called_once_with("xtts", delete_data=False)


def test_get_engine_data_size_passes_through_bridge() -> None:
    bridge = MagicMock()
    bridge.engine_data_size.return_value = {"bytes": 1700000000}
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        client = TestClient(app)
        resp = client.get("/api/engines/xtts/data-size")

    assert resp.status_code == 200
    assert resp.json() == {"bytes": 1700000000}
    bridge.engine_data_size.assert_called_once_with("xtts")


def test_get_engine_data_size_rejects_invalid_engine_id() -> None:
    client = TestClient(app)
    resp = client.get("/api/engines/bad!id/data-size")
    assert resp.status_code == 400
    assert resp.json() == {"status": "error", "message": "Unknown engine."}


def test_delete_engine_rejects_invalid_engine_id() -> None:
    client = TestClient(app)
    resp = client.delete("/api/engines/bad!id?delete_data=true")
    assert resp.status_code == 400
    assert resp.json() == {"status": "error", "message": "Unknown engine."}


def test_delete_engine_refuses_409_when_job_is_active() -> None:
    from types import SimpleNamespace

    active_job = SimpleNamespace(status="running")
    bridge = MagicMock()
    with (
        patch("app.api.routers.engines_registry.get_jobs", return_value={"job-1": active_job}),
        patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge),
    ):
        client = TestClient(app)
        resp = client.delete("/api/engines/xtts?delete_data=true")

    assert resp.status_code == 409
    assert resp.json() == {
        "status": "error",
        "message": "Finish or cancel the jobs in the queue before uninstalling an engine.",
    }
    bridge.remove_plugin.assert_not_called()


def test_delete_engine_maps_tts_409_and_unavailable() -> None:
    from app.engines.errors import EngineUnavailableError
    from app.engines.tts_client import TtsServerResponseError

    bridge = MagicMock()
    bridge.remove_plugin.side_effect = TtsServerResponseError("busy", status_code=409)
    with (
        patch("app.api.routers.engines_registry.get_jobs", return_value={}),
        patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge),
    ):
        client = TestClient(app)
        resp = client.delete("/api/engines/xtts")
    assert resp.status_code == 409
    assert resp.json() == {
        "status": "error",
        "message": "Finish or cancel the jobs in the queue before uninstalling an engine.",
    }

    bridge.remove_plugin.side_effect = EngineUnavailableError("down")
    with (
        patch("app.api.routers.engines_registry.get_jobs", return_value={}),
        patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge),
    ):
        client = TestClient(app)
        resp = client.delete("/api/engines/xtts")
    assert resp.status_code == 503


def test_voice_bridge_remote_handler_tts_client_integration() -> None:
    from app.engines.bridge import VoiceBridge
    from app.engines.tts_client import TtsClient

    tts_client = TtsClient("http://127.0.0.1:7862")
    bridge = VoiceBridge(registry_loader=lambda: {}, tts_client_factory=lambda: tts_client)

    fake_delete_resp = MagicMock()
    fake_delete_resp.status_code = 200
    fake_delete_resp.json.return_value = {"ok": True, "data_deleted": True, "data_errors": []}

    fake_get_resp = MagicMock()
    fake_get_resp.status_code = 200
    fake_get_resp.json.return_value = {"bytes": 2048}

    with (
        patch("app.engines.tts_client.httpx.delete", return_value=fake_delete_resp) as mock_del,
        patch("app.engines.tts_client.httpx.get", return_value=fake_get_resp) as mock_get,
    ):
        del_result = bridge.remove_plugin("xtts", delete_data=True)
        size_result = bridge.engine_data_size("xtts")

    assert del_result["ok"] is True
    assert size_result == {"bytes": 2048}
    assert mock_del.call_args.args[0] == "http://127.0.0.1:7862/engines/xtts?delete_data=true"
    assert mock_del.call_args.kwargs["timeout"] >= 300.0
    assert mock_get.call_args.args[0] == "http://127.0.0.1:7862/engines/xtts/data-size"


def test_remove_plugin_forgets_registry_on_failure() -> None:
    from app.engines.bridge import VoiceBridge

    bridge = VoiceBridge(registry_loader=lambda: {}, tts_client_factory=MagicMock())
    bridge.remote = MagicMock()
    bridge.remote.delete_engine.side_effect = RuntimeError("boom")
    with patch.object(bridge, "_forget_registry") as mock_forget:
        try:
            bridge.remove_plugin("xtts", delete_data=True)
        except RuntimeError:
            pass
    mock_forget.assert_called_once()
