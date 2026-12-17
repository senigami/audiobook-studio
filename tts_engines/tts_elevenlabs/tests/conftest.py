"""Test bootstrap for the ElevenLabs plugin: runs in the Studio checkout and from a standalone clone.

In the Studio checkout the repo root is on ``sys.path``, so ``tts_engines.tts_elevenlabs``
and ``studio_plugin_sdk`` import normally and nothing below does anything.
Standalone, this folder is the repo root, so it registers itself under the
in-tree package name the tests import, and finds the SDK through
``STUDIO_SDK_PATH`` (a directory that contains ``studio_plugin_sdk``, for
example a Studio checkout) when the SDK is not installed.

HTTP is faked at the httpx transport (the network boundary); ffmpeg is the real
binary, so the WAV the tests inspect is the WAV the engine really writes.
"""

from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import sys
import types
from pathlib import Path

import httpx
import pytest

_PLUGIN_ROOT = Path(__file__).resolve().parents[1]
_PACKAGE = "tts_engines.tts_elevenlabs"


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
    top.tts_elevenlabs = package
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

from elevenlabs_test_fakes import FakeElevenLabs  # noqa: E402
from tts_engines.tts_elevenlabs.plugin.core import implementation as impl  # noqa: E402


@pytest.fixture(autouse=True)
def _fresh_model_cache():
    impl.forget_models()
    yield
    impl.forget_models()


@pytest.fixture(scope="session")
def mp3_bytes(tmp_path_factory) -> bytes:
    if shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg is required: the engine converts ElevenLabs MP3 to WAV with it")
    out = tmp_path_factory.mktemp("mp3") / "tone.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "44100", str(out)],
        check=True,
        capture_output=True,
    )
    return out.read_bytes()


@pytest.fixture
def api(monkeypatch) -> FakeElevenLabs:
    fake = FakeElevenLabs()
    real_client = httpx.Client

    def client_with_transport(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(fake)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", client_with_transport)
    return fake
