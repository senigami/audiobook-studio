"""Verification speaks through the warm worker pool, not a fresh one-shot load (#586).

The Engines page Verify button runs ``XttsPlugin.run_test()``. When the warm
worker already holds the model, verification must reuse it so the check takes
seconds; only a cold pool pays the model load. These tests drive the real
``run_test`` -> ``synthesize`` -> ``xtts_generate`` chain and replace only the
process boundaries (R2): the warm worker manager (a subprocess pool) and
``run_cmd_stream`` (the one-shot subprocess).

Verification passes no engine settings, so the warm path is chosen by the
``keep_model_loaded`` default (on) rather than by anything the user saved.
"""
from __future__ import annotations

import wave
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from tts_engines.tts_xtts.plugin.server.engine import XttsPlugin

_IMPL = "tts_engines.tts_xtts.plugin.core.implementation"


class _FakeWarmManager:
    """Stands in for WarmWorkerManager: records jobs and writes a short WAV."""

    def __init__(self, *, model_ready: bool) -> None:
        self.jobs: list[dict] = []
        self._model_ready = model_ready

    def is_model_ready(self) -> bool:
        return self._model_ready

    def run_job(self, job, on_output, cancel_check) -> int:
        self.jobs.append(job)
        with wave.open(job["out_path"], "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(24000)
            wf.writeframes(b"\x00\x00" * 24000 * 5)
        self._model_ready = True
        return 0


def _isolated_plugin_root(tmp_path: Path) -> Path:
    """A fake plugin root whose assets/ holds the bundled latent, as the real one does."""
    root = tmp_path / "fake_plugin"
    server_dir = root / "plugin" / "server"
    server_dir.mkdir(parents=True)
    (server_dir / "engine.py").write_text("# fake\n", encoding="utf-8")
    assets = root / "assets"
    assets.mkdir()
    (assets / "latent.pth").write_bytes(b"fake latent")
    (root / "manifest.json").write_text('{"engine_id": "xtts"}', encoding="utf-8")
    return root


@pytest.fixture(autouse=True)
def _isolated_plugin_data(tmp_path, monkeypatch):
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data")


@pytest.fixture
def warm_path_enabled(monkeypatch):
    # The repo conftest turns the warm path off for unit tests; this test is about it.
    monkeypatch.delenv("XTTS_WARM_WORKER_DISABLED", raising=False)
    activate = MagicMock()
    activate.exists.return_value = True
    with patch(f"{_IMPL}.XTTS_ENV_ACTIVATE", activate):
        yield


@pytest.mark.parametrize("model_ready", [True, False])
def test_verification_runs_on_the_warm_worker_pool(tmp_path, warm_path_enabled, model_ready):
    """Warm or cold, verification goes to the shared pool, never a one-shot load.

    Warm: the pool's loaded model answers at once. Cold: the pool loads the
    model once and keeps it for the renders that follow, which a one-shot
    subprocess would throw away.
    """
    root = _isolated_plugin_root(tmp_path)
    manager = _FakeWarmManager(model_ready=model_ready)
    plugin = XttsPlugin()

    with patch("studio_plugin_sdk.engine.inspect.getfile", return_value=str(root / "plugin" / "server" / "engine.py")), \
         patch.object(plugin, "check_env", return_value=(True, "OK")), \
         patch(f"{_IMPL}._warm_worker_manager", manager), \
         patch(f"{_IMPL}.run_cmd_stream", side_effect=AssertionError("one-shot model load used")):
        assert plugin.model_warm() is model_ready
        result = plugin.run_test()
        assert plugin.model_warm() is True

    assert result.ok, result.message
    assert len(manager.jobs) == 1
    job = manager.jobs[0]
    assert job["speaker_wav"] == str(root / "assets" / "latent.pth")
    assert job["out_path"] == str(tmp_path / "plugin_data" / "xtts" / "test_output.wav")


def _write_test_wav(out_path: str) -> None:
    with wave.open(out_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(b"\x00\x00" * 24000 * 5)


def test_verification_takes_the_saved_settings(tmp_path, warm_path_enabled):
    """#622: the TTS Server passes the saved settings to ``run_test``, and they reach synthesis.

    ``verify_plugin`` passes ``settings=load_settings(...)`` only when
    ``run_test`` takes a ``settings`` keyword. With Keep Model Loaded saved
    off, verification must not start the warm worker that holds the model.
    """
    from app.tts_server.verification import _accepts_settings

    root = _isolated_plugin_root(tmp_path)
    manager = _FakeWarmManager(model_ready=False)
    plugin = XttsPlugin()
    assert _accepts_settings(plugin.run_test)

    def _one_shot(cmd, on_output, cancel_check, env=None):
        _write_test_wav(cmd[cmd.index("--out_path") + 1])
        return 0

    with patch("studio_plugin_sdk.engine.inspect.getfile", return_value=str(root / "plugin" / "server" / "engine.py")), \
         patch.object(plugin, "check_env", return_value=(True, "OK")), \
         patch(f"{_IMPL}._warm_worker_manager", manager), \
         patch(f"{_IMPL}.run_cmd_stream", side_effect=_one_shot) as one_shot:
        result = plugin.run_test(settings={"keep_model_loaded": False})

    assert result.ok, result.message
    assert manager.jobs == [], "Keep Model Loaded off: verification must not use the warm worker"
    assert one_shot.call_count == 1
