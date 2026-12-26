"""The plugin template installs, synthesizes, and stays out of production discovery."""

from __future__ import annotations

import shutil
import wave
from pathlib import Path

from app.core import config
from app.engines.voice.sdk import TTSRequest
from app.tts_server.plugin_loader import discover_plugins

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


def test_template_is_not_in_production_discovery():
    """The production plugin dir holds no template engine, and the template's own
    folder name is not a valid plugin folder, so scanning its parent skips it."""
    production = {p.engine_id for p in discover_plugins(config.PLUGINS_DIR)}
    assert "cloudmock" not in production
    assert not (config.PLUGINS_DIR / "tts_cloudmock").exists()
    assert discover_plugins(TEMPLATE_DIR.parent) == []
