"""Every bundled engine that opts into the shared verify flow must ship a test asset.

An engine whose own ``run_test`` needs no sample file must be named in
``NO_ASSET_ENGINES`` with the reason, so a new engine that merely forgot its
asset still fails instead of being skipped.
"""
from __future__ import annotations

import importlib
import inspect
import json
from pathlib import Path
from unittest.mock import patch

import pytest

from studio_plugin_sdk import StudioTTSEngine
from studio_plugin_sdk.types import VerificationResult

_ENGINES_ROOT = Path(__file__).resolve().parents[2] / "tts_engines"
_MANIFESTS = sorted(_ENGINES_ROOT.glob("*/manifest.json"))

NO_ASSET_ENGINES = {
    "tts_mixed": "delegates to the engines it mixes and has no test of its own",
    "tts_elevenlabs": "run_test speaks with a premade voice from the account's own voice list",
}


def _search_order_for(manifest_path: Path):
    """Return (plugin_dir, asset_search_order) or None if the engine does not use the shared flow."""
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    module_name, class_name = manifest["entry_class"].split(":")
    module = importlib.import_module(f"tts_engines.{manifest_path.parent.name}.{module_name}")
    plugin = getattr(module, class_name)()
    captured: dict = {}

    def record(self, *, asset_search_order=None, **_kw):
        captured["order"] = asset_search_order
        return VerificationResult(ok=True, message="recorded")

    with patch.object(StudioTTSEngine, "run_test", record):
        if "settings" in inspect.signature(plugin.run_test).parameters:
            plugin.run_test(settings={})
        else:
            plugin.run_test()

    if not captured.get("order"):
        return None
    return Path(inspect.getfile(type(plugin))).parents[2], captured["order"]


def test_manifests_are_discovered():
    names = {m.parent.name for m in _MANIFESTS}
    assert {"tts_voxtral", "tts_xtts", "tts_elevenlabs"} <= names


@pytest.mark.parametrize("manifest_path", _MANIFESTS, ids=lambda p: p.parent.name)
def test_shared_run_test_engines_ship_one_of_their_search_assets(manifest_path):
    found = _search_order_for(manifest_path)
    name = manifest_path.parent.name
    if found is None:
        assert name in NO_ASSET_ENGINES, (
            f"{name} does not use the shared run_test flow, so it ships no test asset; "
            "name it in NO_ASSET_ENGINES with the reason or give it an asset search order"
        )
        return
    assert name not in NO_ASSET_ENGINES, f"{name} now uses the shared run_test flow; remove it from NO_ASSET_ENGINES"
    plugin_dir, order = found
    assets = plugin_dir / "assets"
    assert any((assets / name).is_file() for name in order), (
        f"{manifest_path.parent.name}: none of {order} exists in {assets}"
    )
