"""TTS Server lifecycle: READY via lifespan, graceful-shutdown deadline, refresh semantics."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]


def _write_plugin(root: Path, engine_id: str) -> None:
    import json

    d = root / f"tts_{engine_id}"
    d.mkdir()
    (d / "manifest.json").write_text(json.dumps({
        "studio_tts_manifest": "1.0", "contract_version": "1.0", "sdk_version": "1.0",
        "settings_schema_version": "1.0", "event_envelope_version": "1.0",
        "engine_id": engine_id, "display_name": engine_id, "entry_class": "engine:Engine",
        "capabilities": ["synthesis"],
    }))
    (d / "engine.py").write_text(
        "class Engine:\n"
        "    def check_env(self): return True, 'ok'\n"
        "    def check_request(self, req): return True, 'ok'\n"
        "    def info(self): return {}\n"
        "    def settings_schema(self): return {}\n"
        "    def synthesize(self, req): raise NotImplementedError\n"
        "    def shutdown(self): pass\n"
    )


def test_refresh_keeps_present_plugins_untouched_and_loads_added_folders(tmp_path, monkeypatch):
    import app.tts_server.server as server_mod
    from app.tts_server.plugin_loader import LoadedPlugin

    stay_dir = tmp_path / "tts_stays"
    stay_dir.mkdir()
    stays_engine = MagicMock()
    stays = LoadedPlugin(
        folder_name="tts_stays", plugin_dir=stay_dir,
        manifest={"engine_id": "stays"}, engine=stays_engine,
    )
    gone_dir = tmp_path / "tts_gone"  # never created on disk: it was removed
    gone_engine = MagicMock()
    gone = LoadedPlugin(
        folder_name="tts_gone", plugin_dir=gone_dir,
        manifest={"engine_id": "gone"}, engine=gone_engine,
    )
    _write_plugin(tmp_path, "added")

    monkeypatch.setattr(server_mod, "_plugins_dir", tmp_path)
    monkeypatch.setattr(server_mod, "_plugins", [stays, gone])

    resp = TestClient(server_mod.app).post("/plugins/refresh")

    assert resp.status_code == 200
    stays_engine.shutdown.assert_not_called()
    gone_engine.shutdown.assert_called_once()
    ids = sorted(p.engine_id for p in server_mod._plugins)
    assert ids == ["added", "stays"]
    assert next(p for p in server_mod._plugins if p.engine_id == "stays") is stays
