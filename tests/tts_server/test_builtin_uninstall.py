"""Built-in plugin uninstall protection.

``DELETE /engines/{engine_id}`` must refuse to uninstall a plugin whose
engine id is on Studio's built-in allow-list (mixed is the shipped case), must
still uninstall ordinary plugins, and must not trust a manifest that claims
``built_in`` for itself.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.tts_server.plugin_loader import LoadedPlugin


def _plugin(tmp_path, engine_id: str, *, built_in: bool) -> LoadedPlugin:
    plugin_dir = tmp_path / f"tts_{engine_id}"
    plugin_dir.mkdir()
    manifest = {
        "studio_tts_manifest": "1.0",
        "engine_id": engine_id,
        "display_name": engine_id,
        "entry_class": "interface:Engine",
        "capabilities": ["synthesis"],
    }
    if built_in:
        manifest["built_in"] = True
    return LoadedPlugin(folder_name=f"tts_{engine_id}", plugin_dir=plugin_dir, manifest=manifest)


@pytest.fixture()
def client(tmp_path, monkeypatch):
    import app.tts_server.server as server_mod

    plugins = [
        _plugin(tmp_path, "mixed", built_in=True),
        _plugin(tmp_path, "ordinary", built_in=False),
        _plugin(tmp_path, "selfclaim", built_in=True),
    ]
    monkeypatch.setattr(server_mod, "_plugins_dir", tmp_path)
    monkeypatch.setattr(server_mod, "_plugins", plugins)
    return TestClient(server_mod.app), tmp_path


def test_built_in_plugin_cannot_be_uninstalled(client):
    c, tmp_path = client
    resp = c.delete("/engines/mixed")
    assert resp.status_code == 403
    assert "cannot be uninstalled" in resp.json()["detail"]
    # Directory untouched, plugin still registered.
    assert (tmp_path / "tts_mixed").exists()
    assert c.delete("/engines/mixed").status_code == 403


def test_ordinary_plugin_uninstalls(client):
    c, tmp_path = client
    resp = c.delete("/engines/ordinary")
    assert resp.status_code == 200
    assert resp.json()["ok"] is True
    assert not (tmp_path / "tts_ordinary").exists()


def test_manifest_cannot_claim_built_in(client):
    c, tmp_path = client
    resp = c.delete("/engines/selfclaim")
    assert resp.status_code == 200
    assert not (tmp_path / "tts_selfclaim").exists()


def test_health_reports_built_in_from_allow_list_not_manifest(client):
    import app.tts_server.server as server_mod
    from app.tts_server.health import build_engine_detail

    by_id = {p.engine_id: p for p in server_mod._plugins}
    assert build_engine_detail(by_id["mixed"], current_settings={})["built_in"] is True
    assert build_engine_detail(by_id["selfclaim"], current_settings={})["built_in"] is False


def test_registry_and_bridge_carry_allow_list_flag():
    from app.engines.registry import _manifest_from_tts_server_payload

    assert _manifest_from_tts_server_payload({"engine_id": "mixed", "built_in": False}).built_in is True
    assert _manifest_from_tts_server_payload({"engine_id": "xtts", "built_in": True}).built_in is False


def test_loader_warns_and_clears_self_declared_built_in(tmp_path, caplog):
    import json

    from app.tts_server import plugin_loader

    d = tmp_path / "tts_selfclaim"
    d.mkdir()
    (d / "manifest.json").write_text(json.dumps({
        "studio_tts_manifest": "1.0", "contract_version": "1.0", "sdk_version": "1.0",
        "settings_schema_version": "1.0", "event_envelope_version": "1.0",
        "engine_id": "selfclaim", "display_name": "S", "entry_class": "engine:E",
        "capabilities": ["synthesis"], "built_in": True,
    }))
    (d / "engine.py").write_text("x = 1\n")
    with caplog.at_level("WARNING"):
        loaded = plugin_loader.discover_plugins(tmp_path)
    assert any("not a bundled engine id" in r.message for r in caplog.records)
    assert all(not p.manifest.get("built_in") for p in loaded)


def test_uninstall_drops_the_engine_test_result_but_keeps_settings(client):
    """#477: the test result describes the removed install, so it goes with it.

    Since last_test.json moved to plugin data it outlived the plugin folder (and
    the test audio inside it), so a reinstall showed the old version's passed test.
    """
    from unittest.mock import patch

    c, tmp_path = client
    data_dir = tmp_path / "plugin_data" / "ordinary"
    data_dir.mkdir(parents=True)
    (data_dir / "last_test.json").write_text("{}")
    (data_dir / "test_output.wav").write_bytes(b"wav")
    (data_dir / "settings.json").write_text("{}")

    with patch("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data"):
        assert c.delete("/engines/ordinary").status_code == 200

    assert not (data_dir / "last_test.json").exists()
    assert not (data_dir / "test_output.wav").exists()
    assert (data_dir / "settings.json").exists()
