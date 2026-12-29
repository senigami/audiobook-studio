"""Characterization tests for the plugin_loader.py -> plugin_manifest.py split.

Written BEFORE the split (Task 001 of simplification-005) to pin down the
current observable behavior of ``discover_plugins``, ``_load_plugin``,
``_validate_manifest``, and ``_import_engine_class``. These must pass
identically before and after the functions are moved: the manifest-parsing
functions (``_load_manifest``, ``_validate_manifest``, ``_load_optional_json``,
``_check_dependencies``, ``get_manifest_max_concurrent_workers``) move into
``app/tts_server/plugin_manifest.py``; everything else (including
``discover_plugins``, ``_load_plugin``, ``_import_engine_class``) stays in
``app/tts_server/plugin_loader.py``.

Per R2 (mock boundaries only): no mocking of the loader/manifest modules
themselves here — only real files under tmp_path.
"""

from __future__ import annotations

import json
import textwrap

import pytest

from app.tts_server.plugin_loader import (
    PluginLoadError,
    _import_engine_class,
    _validate_manifest,
)


def _minimal_manifest(engine_id="charmock", entry_class="engine:CharMockEngine"):
    return {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": engine_id,
        "display_name": "Characterization Mock Engine",
        "entry_class": entry_class,
        "capabilities": ["synthesis"],
    }


_ENGINE_SRC = """
from app.engines.voice.sdk import TTSResult

class CharMockEngine:
    def info(self): return {}
    def check_env(self): return True, "OK"
    def check_request(self, req): return True, "OK"
    def synthesize(self, req): return TTSResult(ok=True, output_path=req.output_path)
    def settings_schema(self): return {}
"""


def _make_plugin_dir(tmp_path, folder_name, manifest, engine_src=_ENGINE_SRC):
    plugin_dir = tmp_path / folder_name
    plugin_dir.mkdir()
    (plugin_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    if engine_src:
        (plugin_dir / "engine.py").write_text(textwrap.dedent(engine_src), encoding="utf-8")
    return plugin_dir


# ---------------------------------------------------------------------------
# discover_plugins
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# _load_plugin
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# _validate_manifest
# ---------------------------------------------------------------------------


class TestValidateManifestCharacterization:

    def test_invalid_max_concurrent_workers_raises(self):
        manifest = _minimal_manifest()
        manifest["behavior"] = {"max_concurrent_workers": 0}
        with pytest.raises(PluginLoadError, match="max_concurrent_workers"):
            _validate_manifest(manifest=manifest, folder_name="tts_charmock")

    @pytest.mark.parametrize("behavior, message", [
        ({"text_chunk_limit": 250, "text_split_target": 251}, "must not exceed"),
        ({"text_chunk_limit": "250"}, "text_chunk_limit must be an integer"),
        ({"text_split_target": 0}, "text_split_target must be an integer"),
    ])
    def test_bad_text_limits_raise(self, behavior, message):
        manifest = _minimal_manifest()
        manifest["behavior"] = behavior
        with pytest.raises(PluginLoadError, match=message):
            _validate_manifest(manifest=manifest, folder_name="tts_charmock")

    @pytest.mark.parametrize("behavior", [
        {"text_chunk_limit": 250, "text_split_target": 250},
        {"text_chunk_limit": 250},
        {"text_split_target": 900},
    ])
    def test_valid_text_limits_load(self, behavior):
        manifest = _minimal_manifest()
        manifest["behavior"] = behavior
        _validate_manifest(manifest=manifest, folder_name="tts_charmock")


# ---------------------------------------------------------------------------
# _import_engine_class
# ---------------------------------------------------------------------------


class TestImportEngineClassCharacterization:

    def test_missing_module_file_raises(self, tmp_path):
        plugin_dir = tmp_path / "tts_charmock"
        plugin_dir.mkdir()
        manifest = _minimal_manifest()
        with pytest.raises(PluginLoadError, match="not found"):
            _import_engine_class(manifest=manifest, plugin_dir=plugin_dir, folder_name="tts_charmock")

    def test_missing_class_in_module_raises(self, tmp_path):
        plugin_dir = _make_plugin_dir(
            tmp_path, "tts_charmock", _minimal_manifest(entry_class="engine:NoSuchClass"),
            engine_src=_ENGINE_SRC,
        )
        manifest = _minimal_manifest(entry_class="engine:NoSuchClass")
        with pytest.raises(PluginLoadError, match="NoSuchClass"):
            _import_engine_class(manifest=manifest, plugin_dir=plugin_dir, folder_name="tts_charmock")
