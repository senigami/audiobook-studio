"""The plugin template installs, synthesizes, and stays out of production discovery."""

from __future__ import annotations

import ast
import shutil
import wave
from pathlib import Path

from app.core import config
from app.engines.voice.sdk import TTSRequest
from app.tts_server.plugin_loader import discover_plugins
from app.tts_server.verification import verify_plugin

REPO = Path(__file__).parents[2]
TEMPLATE_DIR = REPO / "docs" / "plugin-sdk" / "plugin-template"


def test_template_installs_and_synthesizes(tmp_path: Path):
    plugins_dir = tmp_path / "tts_engines"
    plugins_dir.mkdir()
    shutil.copytree(TEMPLATE_DIR, plugins_dir / "tts_cloudmock")

    loaded = discover_plugins(plugins_dir)

    assert [p.engine_id for p in loaded] == ["cloudmock"]
    plugin = loaded[0]
    assert plugin.load_error is None
    out = tmp_path / "out.wav"
    result = plugin.engine.synthesize(TTSRequest(text="Hello from the template.", output_path=str(out)))
    assert result.ok is True
    with wave.open(str(out), "rb") as wav:
        assert wav.getnframes() > 0


def test_template_passes_verify(tmp_path: Path, monkeypatch):
    """An engine that can't verify can't be turned on, so a copied template must pass."""
    monkeypatch.setattr(config, "PLUGIN_DATA_DIR", tmp_path / "plugin_data")
    monkeypatch.setattr("app.db.performance.record_render_sample", lambda **_: None)
    plugins_dir = tmp_path / "tts_engines"
    plugins_dir.mkdir()
    # Its own id: Python keeps the modules of a plugin another test already loaded.
    copy = plugins_dir / "tts_verifymock"
    shutil.copytree(TEMPLATE_DIR, copy)
    manifest = copy / "manifest.json"
    manifest.write_text(manifest.read_text(encoding="utf-8").replace('"cloudmock"', '"verifymock"'), encoding="utf-8")
    plugin = discover_plugins(plugins_dir)[0]

    result = verify_plugin(plugin)

    assert result.ok is True, result.error
    assert (tmp_path / "plugin_data" / "verifymock" / "test_output.wav").is_file()
    assert not (copy / "assets" / "test_output.wav").exists()


def test_template_never_imports_studio_internals():
    for source in TEMPLATE_DIR.rglob("*.py"):
        for node in ast.walk(ast.parse(source.read_text(encoding="utf-8"))):
            names = [node.module or ""] if isinstance(node, ast.ImportFrom) else (
                [alias.name for alias in node.names] if isinstance(node, ast.Import) else [])
            assert not [n for n in names if n.split(".")[0] == "app"], f"{source.name}: {names}"


def test_template_is_not_in_production_discovery():
    """The production plugin dir holds no template engine, and the template's own
    folder name is not a valid plugin folder, so scanning its parent skips it."""
    production = {p.engine_id for p in discover_plugins(config.PLUGINS_DIR)}
    assert "cloudmock" not in production
    assert not (config.PLUGINS_DIR / "tts_cloudmock").exists()
    assert discover_plugins(TEMPLATE_DIR.parent) == []
