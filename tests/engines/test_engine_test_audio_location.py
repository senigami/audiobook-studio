"""An engine's self-test audio lives in plugin data, never in the plugin folder.

The plugin folder can be a pinned checkout that Studio deletes and clones
again, so a test run must leave it exactly as it was.
"""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from studio_plugin_sdk import StudioTTSEngine, TTSRequest, TTSResult


class _Engine(StudioTTSEngine):
    def check_env(self, settings=None):
        return True, "OK"

    def synthesize(self, req: TTSRequest) -> TTSResult:
        Path(req.output_path).write_bytes(b"wav")
        return TTSResult(ok=True, output_path=req.output_path)

    def info(self):
        return {}

    def check_request(self, req):
        return True, "OK"

    def settings_schema(self):
        return {}


def _tree(root: Path) -> dict[str, bytes]:
    return {str(p.relative_to(root)): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


@pytest.fixture
def plugin_root(tmp_path, monkeypatch):
    root = tmp_path / "tts_engines" / "tts_mock"
    (root / "plugin" / "server").mkdir(parents=True)
    (root / "plugin" / "server" / "engine.py").write_text("# engine\n", encoding="utf-8")
    (root / "assets").mkdir()
    (root / "assets" / "voice.wav").write_bytes(b"ref")
    (root / "manifest.json").write_text(json.dumps({"engine_id": "mock"}), encoding="utf-8")
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data")
    return root


def test_run_test_leaves_the_plugin_folder_unchanged(plugin_root, tmp_path):
    before = _tree(plugin_root)
    engine_file = str(plugin_root / "plugin" / "server" / "engine.py")

    with patch("studio_plugin_sdk.engine.inspect.getfile", return_value=engine_file):
        result = _Engine().run_test(asset_search_order=["voice.wav"])

    assert result.ok, result.message
    assert _tree(plugin_root) == before
    assert (tmp_path / "plugin_data" / "mock" / "test_output.wav").read_bytes() == b"wav"


def test_an_engine_with_its_own_run_test_gets_the_same_path(plugin_root, tmp_path):
    engine_file = str(plugin_root / "plugin" / "server" / "engine.py")

    with patch("studio_plugin_sdk.engine.inspect.getfile", return_value=engine_file):
        path = _Engine().test_output_path()

    assert path == tmp_path / "plugin_data" / "mock" / "test_output.wav"
    assert path.parent.is_dir()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app.api.web import app as fastapi_app

    return TestClient(fastapi_app)


def _registry():
    return {"mock": SimpleNamespace(manifest=SimpleNamespace(module_path="tts_engines.tts_mock.plugin.server.engine"))}


def test_studio_plays_the_test_audio_from_plugin_data(plugin_root, tmp_path, client):
    data_dir = tmp_path / "plugin_data" / "mock"
    data_dir.mkdir(parents=True)
    (data_dir / "test_output.wav").write_bytes(b"from plugin data")
    bridge = MagicMock()
    bridge.run_test.return_value = {"ok": True}

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=bridge), \
         patch("app.engines.registry.load_engine_registry", return_value=_registry()), \
         patch("app.core.config.PLUGINS_DIR", plugin_root.parent):
        tested = client.post("/api/engines/mock/test")
        audio = client.get("/api/engines/mock/test/audio")

    assert tested.status_code == 200, tested.text
    assert audio.content == b"from plugin data"


def test_plugin_data_audio_wins_over_an_old_file_in_the_plugin_folder(plugin_root, tmp_path, client):
    (plugin_root / "assets" / "test_output.wav").write_bytes(b"old install")
    data_dir = tmp_path / "plugin_data" / "mock"
    data_dir.mkdir(parents=True)
    (data_dir / "test_output.wav").write_bytes(b"new")

    with patch("app.engines.registry.load_engine_registry", return_value=_registry()), \
         patch("app.core.config.PLUGINS_DIR", plugin_root.parent):
        audio = client.get("/api/engines/mock/test/audio")

    assert audio.content == b"new"


def test_an_engine_on_an_older_sdk_still_plays_from_its_own_folder(plugin_root, client):
    (plugin_root / "assets" / "test_output.wav").write_bytes(b"older sdk")

    with patch("app.engines.registry.load_engine_registry", return_value=_registry()), \
         patch("app.core.config.PLUGINS_DIR", plugin_root.parent):
        audio = client.get("/api/engines/mock/test/audio")

    assert audio.content == b"older sdk"
