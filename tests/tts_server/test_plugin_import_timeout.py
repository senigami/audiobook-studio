"""A plugin whose import never returns is skipped; the rest still load."""

from __future__ import annotations

import builtins
import threading

from app.tts_server import plugin_loader
from app.tts_server.plugin_loader import discover_plugins
from tests.engines.test_plugin_loader import (
    _make_plugin_dir,
    _minimal_manifest,
    _mock_engine_src,
)

# Importing the module blocks until the test releases it, so no sleep sets the pace.
_HANGING_ENGINE = "import builtins\nbuiltins._hang_plugin_release.wait()\n" + _mock_engine_src()


def test_hanging_import_is_abandoned_at_the_timeout_and_others_load(tmp_path, monkeypatch):
    release = threading.Event()
    monkeypatch.setattr(builtins, "_hang_plugin_release", release, raising=False)
    monkeypatch.setattr(plugin_loader, "_IMPORT_TIMEOUT_SECONDS", 0.2)

    _make_plugin_dir(tmp_path, "tts_hang", _minimal_manifest("hang"), _HANGING_ENGINE)
    _make_plugin_dir(tmp_path, "tts_good", _minimal_manifest("good"), _mock_engine_src())

    result: dict = {}
    done = threading.Event()

    def _discover() -> None:
        result["loaded"] = discover_plugins(tmp_path)
        done.set()

    runner = threading.Thread(target=_discover, daemon=True)
    runner.start()
    try:
        finished = done.wait(10.0)
    finally:
        release.set()
        runner.join(timeout=10.0)

    assert finished, "discover_plugins hung on a plugin whose import never returns"
    by_id = {p.engine_id: p for p in result["loaded"]}
    assert "good" in by_id and by_id["good"].engine is not None
    hung = by_id.get("hang")
    assert hung is None or hung.engine is None, "the hung plugin must not load an engine"
    if hung is not None:
        assert "timed out" in (hung.load_error or "").lower()
