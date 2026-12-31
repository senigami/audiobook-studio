"""App startup/shutdown wiring: recovery order and TTS server shutdown."""

from __future__ import annotations

import threading
from unittest.mock import patch

import app.api.web as web
import app.engines.watchdog as watchdog_mod
from app.orchestration.scheduler.resources import is_paused, set_paused


class FakeWatchdog:
    def __init__(self) -> None:
        self.stopped = threading.Event()

    def stop(self) -> None:
        self.stopped.set()


def test_shutdown_event_stops_the_tts_server(monkeypatch):
    fake = FakeWatchdog()
    monkeypatch.setattr(watchdog_mod, "_global_watchdog", fake)

    with patch("app.engines.proc_utils.terminate_all_subprocesses"):
        web.shutdown_event()

    assert fake.stopped.is_set(), "shutdown must stop the TTS server watchdog"


def test_recovery_runs_after_boot_and_after_the_saved_pause_is_restored():
    """With the queue paused at shutdown, recovery sees the pause and a finished boot."""
    set_paused(True)
    set_paused_calls: list[bool] = []
    observed: dict[str, bool] = {}
    boot_done = threading.Event()

    def fake_boot_studio():
        boot_done.set()

    def fake_recovery(_contexts):
        observed["boot_done"] = boot_done.is_set()
        observed["paused"] = is_paused()

    real_set_paused = set_paused

    def spy_set_paused(value):
        set_paused_calls.append(value)
        real_set_paused(value)

    try:
        # Simulate a fresh process: the saved setting says paused, the flag is clear.
        from app.orchestration.scheduler import resources

        resources._pause_flag.clear()
        with patch("app.core.boot.boot_studio", side_effect=fake_boot_studio), \
             patch("app.core.boot.run_startup_recovery", side_effect=fake_recovery), \
             patch("app.orchestration.scheduler.resources.set_paused", side_effect=spy_set_paused):
            web.startup_event()
            for t in threading.enumerate():
                if t.name == "StudioBoot":
                    t.join(timeout=10)
    finally:
        real_set_paused(False)

    assert set_paused_calls == [True]
    assert observed == {"boot_done": True, "paused": True}
