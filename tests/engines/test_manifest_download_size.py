"""``resource.download_mb`` is optional, whole megabytes, information only."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.tts_server.plugin_loader import PluginLoadError
from app.tts_server.plugin_manifest import _validate_manifest

XTTS = Path(__file__).parents[2] / "tts_engines" / "tts_xtts" / "manifest.json"


def _manifest(**resource):
    manifest = json.loads(XTTS.read_text(encoding="utf-8"))
    manifest["resource"] = {k: v for k, v in manifest["resource"].items() if k != "download_mb"}
    manifest["resource"].update(resource)
    return manifest


@pytest.mark.parametrize("resource", [{}, {"download_mb": 0}, {"download_mb": 1800}])
def test_absent_zero_and_positive_load(resource):
    _validate_manifest(manifest=_manifest(**resource), folder_name="tts_xtts")


@pytest.mark.parametrize("value", [-1, 1.8, "1800", True, None])
def test_a_bad_size_is_refused(value):
    with pytest.raises(PluginLoadError, match="download_mb"):
        _validate_manifest(manifest=_manifest(download_mb=value), folder_name="tts_xtts")


def test_xtts_declares_its_download():
    assert json.loads(XTTS.read_text(encoding="utf-8"))["resource"]["download_mb"] == 1800
