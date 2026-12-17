"""Test bootstrap for the Voxtral plugin: runs in the Studio checkout and from a standalone clone.

In the Studio checkout the repo root is on ``sys.path``, so ``tts_engines.tts_voxtral``
and ``studio_plugin_sdk`` import normally and nothing below does anything.
Standalone, this folder is the repo root, so it registers itself under the
in-tree package name the tests import, and finds the SDK through
``STUDIO_SDK_PATH`` (a directory that contains ``studio_plugin_sdk``, for
example a Studio checkout) when the SDK is not installed.

Nothing here touches the Studio host: every host service the plugin uses sits
behind the plugin context, which the tests replace at that boundary.
"""

from __future__ import annotations

import importlib.util
import os
import sys
import types
from pathlib import Path

import pytest

_PLUGIN_ROOT = Path(__file__).resolve().parents[1]
_PACKAGE = "tts_engines.tts_voxtral"


def _register_plugin_package() -> None:
    if importlib.util.find_spec("tts_engines") is not None:
        return
    top = types.ModuleType("tts_engines")
    top.__path__ = []  # namespace-style: children are registered by hand below
    sys.modules["tts_engines"] = top
    spec = importlib.util.spec_from_file_location(
        _PACKAGE, _PLUGIN_ROOT / "__init__.py", submodule_search_locations=[str(_PLUGIN_ROOT)]
    )
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE] = package
    top.tts_voxtral = package
    spec.loader.exec_module(package)


def _locate_sdk() -> None:
    if importlib.util.find_spec("studio_plugin_sdk") is not None:
        return
    sdk_parent = os.environ.get("STUDIO_SDK_PATH", "")
    if sdk_parent and (Path(sdk_parent) / "studio_plugin_sdk").is_dir():
        sys.path.append(str(Path(sdk_parent).resolve()))
        return
    pytest.exit(
        "studio_plugin_sdk is not importable. Install it, or set STUDIO_SDK_PATH to a "
        "directory that contains the studio_plugin_sdk package (for example a Studio checkout).",
        returncode=2,
    )


_register_plugin_package()
_locate_sdk()
