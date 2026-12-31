"""A plugin can only write under plugin_data/<its own engine id>/."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.tts_server import settings_store


@pytest.fixture
def data_root(tmp_path, monkeypatch):
    root = tmp_path / "plugin_data"
    root.mkdir()
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", root)
    return root


@pytest.mark.parametrize("bad", ["../escape", "a/b", "..", "/abs"])
def test_settings_store_rejects_traversal_ids(bad):
    with pytest.raises(ValueError):
        settings_store.validate_engine_id(bad)


def test_settings_file_stays_inside_plugin_data(data_root):
    plugin_dir = Path("/plugins/tts_demo")
    path = settings_store._runtime_file(plugin_dir, "settings.json")
    assert path.parent == data_root / "demo"
    with pytest.raises(ValueError):
        settings_store._runtime_file(plugin_dir, "../../outside.json")


@pytest.mark.parametrize("bad", ["../escape", "a/b", ".."])
def test_ctx_plugin_data_dir_rejects_traversal(data_root, bad):
    from studio_plugin_sdk.context import StudioPluginContext

    ctx = StudioPluginContext.__new__(StudioPluginContext)
    ctx._engine_id = "demo"
    with pytest.raises(ValueError):
        ctx.get_plugin_data_dir(bad)
    assert not (data_root.parent / "escape").exists()
    assert Path(ctx.get_plugin_data_dir()) == data_root / "demo"
