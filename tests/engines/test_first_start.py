"""First start verifies and turns on the bundled engines (#635, ADR-0016).

The bridge is the boundary: a fake stands in for the TTS Server behind
``VoiceBridge`` (R2). Studio settings are the real store under the test
data dir from conftest.
"""

from __future__ import annotations

import sys
import threading
from typing import Any
from unittest.mock import patch

import pytest

from app.db.state import get_settings, update_settings
from app.engines import first_start
from app.engines.first_start import RECORD_KEY, run_first_start


class FakeBridge:
    def __init__(self, entries: list[dict[str, Any]], *, verify_ok: bool = True, verify_gate=None):
        self.entries = entries
        self.verify_ok = verify_ok
        self.verify_gate = verify_gate
        self.verify_started = threading.Event()
        self.verify_calls: list[str] = []
        self.settings_calls: list[tuple[str, dict]] = []
        self.guard_held: list[bool] = []

    def describe_registry(self):
        return [dict(e) for e in self.entries]

    def verify_engine(self, engine_id):
        self.verify_calls.append(engine_id)
        self.verify_started.set()
        if self.verify_gate is not None:
            self.verify_gate.wait(timeout=5)
        if self.verify_ok:
            return {"engine_id": engine_id, "ok": True, "duration_sec": 1.0, "error": None}
        return {"engine_id": engine_id, "ok": False, "duration_sec": None, "error": "model failed to load"}

    def update_engine_settings(self, engine_id, settings):
        self.settings_calls.append((engine_id, dict(settings)))
        if "enabled" in settings:
            self.guard_held.append(first_start.user_choice_guard().locked())
        return {"ok": True, "settings": settings, "verification_cleared": False}


def _xtts(**overrides):
    entry = {
        "engine_id": "xtts",
        "version": "1.0.1",
        "status": "unverified",
        "verified": False,
        "enabled": False,
        "current_settings": {},
    }
    entry.update(overrides)
    return entry


def _record():
    return get_settings().get(RECORD_KEY)


@pytest.fixture(autouse=True)
def clean_record(monkeypatch):
    monkeypatch.setattr(first_start, "QUIT_GRACE_SECONDS", 0)
    update_settings({RECORD_KEY: None})
    yield
    update_settings({RECORD_KEY: None})


def test_fresh_install_verifies_then_enables():
    bridge = FakeBridge([_xtts()])

    assert run_first_start(bridge) == {"xtts": "enabled"}

    assert bridge.verify_calls == ["xtts"]
    assert bridge.settings_calls == [("xtts", {"enabled": True})]
    entry = _record()["engines"]["xtts"]
    assert _record()["version"] == 1
    assert entry["outcome"] == "enabled"
    assert entry["engine_version"] == "1.0.1"


def test_already_verified_engine_is_turned_on_without_verifying_again():
    bridge = FakeBridge([_xtts(verified=True, status="ready")])

    assert run_first_start(bridge) == {"xtts": "enabled"}

    assert bridge.verify_calls == []
    assert bridge.settings_calls == [("xtts", {"enabled": True})]


def test_failed_verify_leaves_engine_off():
    bridge = FakeBridge([_xtts()], verify_ok=False)

    assert run_first_start(bridge) == {"xtts": "verify_failed"}

    assert bridge.verify_calls == ["xtts"]
    assert bridge.settings_calls == []
    assert _record()["engines"]["xtts"]["outcome"] == "verify_failed"


def test_a_failed_check_runs_again_at_the_next_start_and_can_pass():
    # Studio was closed, or offline, while the first check waited for the model.
    run_first_start(FakeBridge([_xtts()], verify_ok=False))
    bridge = FakeBridge([_xtts()])

    assert run_first_start(bridge) == {"xtts": "enabled"}

    assert bridge.settings_calls == [("xtts", {"enabled": True})]
    assert "failed_checks" not in _record()["engines"]["xtts"]


def test_checks_stop_after_three_failures():
    bridge = FakeBridge([_xtts()], verify_ok=False)

    results = [run_first_start(bridge)["xtts"] for _ in range(4)]

    assert results == ["verify_failed"] * 3 + ["skip:already_ran"]
    assert bridge.verify_calls == ["xtts"] * 3


def test_quitting_studio_during_the_check_is_not_recorded_as_a_failure(monkeypatch):
    # Quitting fails the check first and ends the process moments later, so the
    # thread dies inside the grace wait. SystemExit stands in for that.
    waits = []

    def process_ends(seconds):
        waits.append(seconds)
        raise SystemExit

    monkeypatch.setattr(first_start, "QUIT_GRACE_SECONDS", 30)
    monkeypatch.setattr(first_start.time, "sleep", process_ends)

    with pytest.raises(SystemExit):
        run_first_start(FakeBridge([_xtts()], verify_ok=False))

    assert waits == [30]
    assert _record() is None


def test_a_failure_recorded_before_the_count_existed_is_tried_again():
    update_settings({RECORD_KEY: {"version": 1, "engines": {
        "xtts": {"engine_version": _xtts()["version"], "outcome": "verify_failed", "at": "2026-12-25T12:00:00Z"},
    }}})

    assert run_first_start(FakeBridge([_xtts()])) == {"xtts": "enabled"}


def test_user_turned_off_stays_off():
    update_settings({RECORD_KEY: {"version": 1, "engines": {"xtts": {"user_choice": False}}}})
    bridge = FakeBridge([_xtts()])

    # Across restarts: every start leaves it alone.
    for _ in range(2):
        assert run_first_start(bridge) == {"xtts": "skip:user_decided"}

    assert bridge.verify_calls == []
    assert bridge.settings_calls == []


def test_explicit_off_in_plugin_settings_stays_off():
    bridge = FakeBridge([_xtts(current_settings={"enabled": False})])

    assert run_first_start(bridge) == {"xtts": "user_off"}

    assert bridge.verify_calls == []
    assert bridge.settings_calls == []
    assert _record()["engines"]["xtts"]["outcome"] == "user_off"


def test_user_switching_during_verify_wins():
    gate = threading.Event()
    bridge = FakeBridge([_xtts()], verify_gate=gate)
    worker = threading.Thread(target=run_first_start, args=(bridge,))
    worker.start()
    try:
        # The user turns it off while the verify is still running.
        assert bridge.verify_started.wait(timeout=5)
        first_start.record_user_enable_choice("xtts", False)
    finally:
        gate.set()
        worker.join(timeout=5)

    assert bridge.verify_calls == ["xtts"]
    assert bridge.settings_calls == []


def test_runs_once_per_engine_version():
    bridge = FakeBridge([_xtts()])
    run_first_start(bridge)
    assert run_first_start(bridge) == {"xtts": "skip:already_ran"}
    assert bridge.verify_calls == ["xtts"]

    upgraded = FakeBridge([_xtts(version="1.1.0")])
    assert run_first_start(upgraded) == {"xtts": "enabled"}
    assert upgraded.verify_calls == ["xtts"]
    assert _record()["engines"]["xtts"]["engine_version"] == "1.1.0"


def test_engine_not_installed_is_tried_again_next_start():
    bridge = FakeBridge([_xtts(status="needs_setup")])

    assert run_first_start(bridge) == {"xtts": "skip:not_ready"}

    assert bridge.verify_calls == []
    assert _record() is None


def test_already_on_is_recorded_and_left_alone():
    bridge = FakeBridge([_xtts(enabled=True, verified=True, status="ready")])

    assert run_first_start(bridge) == {"xtts": "already_on"}

    assert bridge.verify_calls == []
    assert bridge.settings_calls == []


def test_unknown_record_version_is_left_alone():
    stored = {"version": 2, "engines": {"xtts": {"something": "new"}}}
    update_settings({RECORD_KEY: stored})
    bridge = FakeBridge([_xtts()])

    assert run_first_start(bridge) == {}
    first_start.record_user_enable_choice("xtts", False)

    assert bridge.verify_calls == []
    assert _record() == stored


def test_other_engines_untouched():
    bridge = FakeBridge([_xtts(engine_id="voxtral"), _xtts(engine_id="mixed")])

    assert run_first_start(bridge) == {}

    assert bridge.verify_calls == []
    assert bridge.settings_calls == []


def test_engine_list_unavailable_records_nothing():
    class Down(FakeBridge):
        def describe_registry(self):
            raise RuntimeError("TTS Server is unavailable")

    assert run_first_start(Down([])) == {}
    assert _record() is None


def test_settings_route_records_user_choice():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    bridge = FakeBridge([])
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        response = TestClient(fastapi_app).put("/api/engines/xtts/settings", json={"enabled": False})

    assert response.status_code == 200
    assert _record() == {"version": 1, "engines": {"xtts": {"user_choice": False}}}


def test_settings_route_without_enabled_records_nothing():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    bridge = FakeBridge([])
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        response = TestClient(fastapi_app).put("/api/engines/xtts/settings", json={"temperature": 0.7})

    assert response.status_code == 200
    assert _record() is None


@pytest.mark.engine_first_start
def test_boot_does_not_wait_for_first_start():
    import app.core.boot as boot

    gate = threading.Event()
    bridge = FakeBridge([_xtts()], verify_gate=gate)
    boot._booted = False
    try:
        with patch("app.engines.watchdog.start_watchdog"), \
             patch("app.engines.bridge.create_voice_bridge", return_value=bridge):
            boot.boot_studio()  # returns while the verify is held open
            assert bridge.verify_started.wait(timeout=5)
            thread = next(t for t in threading.enumerate() if t.name == first_start.THREAD_NAME and t.is_alive())
            assert thread.daemon
            assert thread.is_alive()
            gate.set()
            thread.join(timeout=5)
    finally:
        gate.set()
        boot._booted = False

    assert bridge.verify_calls == ["xtts"]
    assert bridge.settings_calls == [("xtts", {"enabled": True})]


@pytest.mark.engine_first_start
def test_boot_skips_first_start_when_tts_server_did_not_start():
    import app.core.boot as boot

    boot._booted = False
    try:
        with patch("app.engines.watchdog.start_watchdog", side_effect=Exception("no server")), \
             patch("app.engines.first_start.start_first_start_thread") as start:
            boot.boot_studio()
    finally:
        boot._booted = False

    start.assert_not_called()


def test_import_starts_nothing():
    import importlib

    original = sys.modules.pop("app.engines.first_start")
    before = {t.ident for t in threading.enumerate()}
    try:
        importlib.import_module("app.engines.first_start")
        started = [t for t in threading.enumerate() if t.ident not in before]
    finally:
        sys.modules["app.engines.first_start"] = original
        import app.engines
        app.engines.first_start = original

    assert started == []


def test_enable_and_user_switch_share_one_lock():
    """First start's switch-on and the route's save both hold the choice lock (review finding)."""
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    bridge = FakeBridge([_xtts()])
    run_first_start(bridge)
    route_bridge = FakeBridge([])
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=route_bridge):
        TestClient(fastapi_app).put("/api/engines/xtts/settings", json={"enabled": False})

    assert bridge.guard_held == [True]
    assert route_bridge.guard_held == [True]
    assert not first_start.user_choice_guard().locked()


def test_tts_server_runs_one_verify_at_a_time_per_engine():
    """The first-start verify and a Verify click never run together (review finding)."""
    from types import SimpleNamespace
    from app.tts_server import server

    plugin = SimpleNamespace(engine_id="xtts", verified=False, verification_error=None)
    first_entered = threading.Event()
    second_entered = threading.Event()
    release = threading.Event()
    state = {"active": 0, "max": 0}
    lock = threading.Lock()

    def fake_verify(_plugin):
        if first_entered.is_set():
            second_entered.set()
        with lock:
            state["active"] += 1
            state["max"] = max(state["max"], state["active"])
        first_entered.set()
        release.wait(timeout=5)
        with lock:
            state["active"] -= 1
        return SimpleNamespace(ok=True, duration_sec=0.1, error=None)

    with patch.object(server, "_plugin_by_id", return_value=plugin), \
         patch.object(server, "verify_plugin", side_effect=fake_verify):
        workers = [threading.Thread(target=server.reverify_engine, args=("xtts",)) for _ in range(2)]
        workers[0].start()
        assert first_entered.wait(timeout=5)
        workers[1].start()
        # Bounded wait for something that must not happen while the first verify runs.
        overlapped = second_entered.wait(timeout=0.5)
        release.set()
        for worker in workers:
            worker.join(timeout=5)

    assert not overlapped
    assert state["max"] == 1
    assert second_entered.is_set()  # the second verify still ran, after the first


def test_unmarked_tests_never_start_the_first_start_thread():
    """conftest keeps boot's thread out of ordinary boot tests (review finding)."""
    import app.core.boot as boot

    with patch("app.engines.first_start.start_first_start_thread") as start:
        boot.run_engine_first_start()

    start.assert_not_called()
