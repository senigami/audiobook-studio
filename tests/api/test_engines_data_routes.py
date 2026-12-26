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


def test_delete_engine_rejects_invalid_engine_id() -> None:
    client = TestClient(app)
    resp = client.delete("/api/engines/bad!id?delete_data=true")
    assert resp.status_code == 400
