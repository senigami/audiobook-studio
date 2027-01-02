"""First start verifies and turns on the bundled engines (#635, ADR-0016).

The bridge is the boundary: a fake stands in for the TTS Server behind
``VoiceBridge`` (R2). Studio settings are the real store under the test
data dir from conftest.
"""

from __future__ import annotations

import json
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
        self.verify_timeouts: list[float | None] = []

    def describe_registry(self):
        return [dict(e) for e in self.entries]

    def verify_engine(self, engine_id, timeout=None):
        self.verify_timeouts.append(timeout)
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
    monkeypatch.setattr(first_start, "_states", {}, raising=False)
    monkeypatch.setattr(first_start, "_tokens", {}, raising=False)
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


# --- the state the pages read ------------------------------------------------


def _shown(bridge_entry=None):
    """What an engine list carries for XTTS right now."""
    return first_start.attach_first_start([bridge_entry or _xtts()])[0]["first_start"]


@pytest.fixture
def events(monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr("app.api.ws.broadcast_studio_event", sent.append)
    return sent


def _states_sent(events):
    return [event["payload"]["details"]["state"] for event in events]


def test_state_is_checking_while_the_verify_runs_then_clears(events):
    gate = threading.Event()
    bridge = FakeBridge([_xtts()], verify_gate=gate)
    worker = threading.Thread(target=run_first_start, args=(bridge,))
    worker.start()
    try:
        assert bridge.verify_started.wait(timeout=5)
        assert _shown() == {"version": 1, "state": "checking", "error": None}
    finally:
        gate.set()
        worker.join(timeout=5)

    assert _shown(_xtts(enabled=True)) is None
    assert _states_sent(events) == ["checking", "enabled"]
    assert events[0]["topic"] == "system.events"
    assert events[0]["payload"]["details"] == {
        "version": 1, "kind": "engine_first_start", "engineId": "xtts", "state": "checking",
    }


def test_state_is_failed_before_the_grace_wait(monkeypatch, events):
    seen = []
    monkeypatch.setattr(first_start.time, "sleep", lambda _s: seen.append(_shown()))

    run_first_start(FakeBridge([_xtts()], verify_ok=False))

    assert seen == [{"version": 1, "state": "failed", "error": "model failed to load"}]
    assert _states_sent(events) == ["checking", "failed"]


def test_an_exception_ends_as_failed_never_checking():
    class Boom(FakeBridge):
        def verify_engine(self, engine_id, timeout=None):
            raise RuntimeError("request timed out")

    assert run_first_start(Boom([_xtts()])) == {"xtts": "error"}

    assert _shown() == {"version": 1, "state": "failed", "error": None}


def test_user_switching_clears_the_state_and_a_late_failure_stays_quiet(events):
    gate = threading.Event()
    bridge = FakeBridge([_xtts()], verify_ok=False, verify_gate=gate)
    worker = threading.Thread(target=run_first_start, args=(bridge,))
    worker.start()
    try:
        assert bridge.verify_started.wait(timeout=5)
        first_start.record_user_enable_choice("xtts", False)
        assert _shown() is None
    finally:
        gate.set()
        worker.join(timeout=5)

    assert _shown() is None
    assert _states_sent(events) == ["checking", "cleared"]


def test_repeated_failures_still_show_as_failed_after_a_restart(monkeypatch):
    for _ in range(3):
        run_first_start(FakeBridge([_xtts()], verify_ok=False))
    monkeypatch.setattr(first_start, "_states", {})  # a new process

    assert run_first_start(FakeBridge([_xtts()])) == {"xtts": "skip:already_ran"}

    assert _shown() == {"version": 1, "state": "failed", "error": None}
    assert _shown(_xtts(enabled=True)) is None
    assert _shown(_xtts(version="1.1.0")) is None


def test_every_engine_carries_the_field():
    entries = first_start.attach_first_start([_xtts(engine_id="voxtral"), _xtts(engine_id="mixed")])

    assert [e["first_start"] for e in entries] == [None, None]


def test_first_start_waits_longer_than_five_minutes_for_the_download():
    """Only the HTTP boundary is faked; the model arrives after 20 minutes."""
    import httpx

    from app.engines.bridge import VoiceBridge
    from app.engines.tts_client import TtsClient

    timeouts: dict[str, float] = {}

    def reply(method, url, body):
        return httpx.Response(200, json=body, request=httpx.Request(method, url))

    def get(url, **_kwargs):
        return reply("GET", url, [_xtts()])

    def post(url, *, json, timeout, **_kwargs):
        timeouts["verify"] = timeout
        if timeout < 20 * 60:
            raise httpx.ReadTimeout("still downloading")
        return reply("POST", url, {"ok": True, "error": None})

    def put(url, **_kwargs):
        return reply("PUT", url, {"ok": True})

    bridge = VoiceBridge(registry_loader=lambda: {}, tts_client_factory=lambda: TtsClient("http://tts.test"))
    with patch.object(httpx, "get", get), patch.object(httpx, "post", post), patch.object(httpx, "put", put):
        result = run_first_start(bridge)

    assert result == {"xtts": "enabled"}
    assert timeouts["verify"] == 2 * 60 * 60


def test_an_ordinary_verify_keeps_the_five_minute_limit():
    import httpx

    from app.engines.tts_client import TtsClient

    seen = []

    def post(url, *, json, timeout, **_kwargs):
        seen.append(timeout)
        return httpx.Response(200, json={"ok": True}, request=httpx.Request("POST", url))

    with patch.object(httpx, "post", post):
        TtsClient("http://tts.test").verify_engine("xtts")

    assert seen == [300.0]


def test_both_engine_lists_carry_first_start():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    bridge = FakeBridge([_xtts(), _xtts(engine_id="voxtral")])
    client = TestClient(fastapi_app)
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge):
        listed = client.get("/api/engines").json()
        home = client.get("/api/home").json()["engines"]

    assert [e["first_start"] for e in listed] == [None, None]
    assert [e["first_start"] for e in home] == [None, None]


def _join_first_start():
    for thread in threading.enumerate():
        if thread.name == first_start.THREAD_NAME:
            thread.join(timeout=5)


def test_try_again_checks_again_after_three_failures_and_returns_at_once():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    for _ in range(3):
        run_first_start(FakeBridge([_xtts()], verify_ok=False))
    gate = threading.Event()
    bridge = FakeBridge([_xtts()], verify_gate=gate)
    try:
        with patch("app.engines.bridge.create_voice_bridge", return_value=bridge):
            response = TestClient(fastapi_app).post("/api/engines/xtts/first-start/retry")
            assert response.status_code == 200
            assert _shown()["state"] == "checking"  # answered while the verify is held
            assert bridge.verify_started.wait(timeout=5)
            gate.set()
            _join_first_start()
    finally:
        gate.set()

    assert bridge.settings_calls == [("xtts", {"enabled": True})]
    assert bridge.verify_timeouts == [2 * 60 * 60]
    assert _shown(_xtts(enabled=True)) is None


def test_try_again_ends_as_failed_when_the_engine_list_is_down():
    class Down(FakeBridge):
        def describe_registry(self):
            raise RuntimeError("TTS Server is unavailable")

    first_start.retry_first_start("xtts", bridge_factory=lambda: Down([]))
    _join_first_start()

    assert _shown()["state"] == "failed"


def test_try_again_is_refused_for_an_engine_first_start_does_not_own():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    response = TestClient(fastapi_app).post("/api/engines/voxtral/first-start/retry")

    assert response.status_code == 404


# --- only the newest check counts --------------------------------------------


@pytest.fixture
def held_grace(monkeypatch):
    """The quit grace as a clock the test controls: the wait ends when released."""
    entered, release = threading.Event(), threading.Event()

    def wait(_seconds):
        entered.set()
        release.wait(timeout=5)

    monkeypatch.setattr(first_start.time, "sleep", wait)
    yield entered, release
    release.set()


def test_an_older_check_changes_nothing_after_try_again(held_grace, events):
    entered, release = held_grace
    old = threading.Thread(target=run_first_start, args=(FakeBridge([_xtts()], verify_ok=False),))
    old.start()
    assert entered.wait(timeout=5)
    gate = threading.Event()
    retry = FakeBridge([_xtts()], verify_gate=gate)
    try:
        first_start.retry_first_start("xtts", bridge_factory=lambda: retry)
        assert retry.verify_started.wait(timeout=5)
        release.set()  # the first check's grace ends while the new one still runs
        old.join(timeout=5)

        assert _shown() == {"version": 1, "state": "checking", "error": None}
        assert _record() is None
        assert _states_sent(events).count("failed") == 1
        assert _states_sent(events)[-1] == "checking"
    finally:
        gate.set()
        _join_first_start()

    assert _record()["engines"]["xtts"]["outcome"] == "enabled"


def test_the_startup_check_leaves_a_running_try_again_alone(events):
    for _ in range(3):
        run_first_start(FakeBridge([_xtts()], verify_ok=False))
    gate = threading.Event()
    retry = FakeBridge([_xtts()], verify_gate=gate)
    startup = FakeBridge([_xtts()])
    try:
        first_start.retry_first_start("xtts", bridge_factory=lambda: retry)
        assert retry.verify_started.wait(timeout=5)
        run_first_start(startup)

        assert _shown()["state"] == "checking"
    finally:
        gate.set()
        _join_first_start()

    assert startup.verify_calls == []
    assert retry.settings_calls == [("xtts", {"enabled": True})]
    assert _record()["engines"]["xtts"]["outcome"] == "enabled"


def test_a_second_startup_check_does_not_replace_the_running_one():
    gate = threading.Event()
    first = FakeBridge([_xtts()], verify_gate=gate)
    second = FakeBridge([_xtts()])
    worker = threading.Thread(target=run_first_start, args=(first,))
    worker.start()
    try:
        assert first.verify_started.wait(timeout=5)
        assert run_first_start(second) == {"xtts": "skip:already_checking"}
    finally:
        gate.set()
        worker.join(timeout=5)

    assert second.verify_calls == []
    assert first.settings_calls == [("xtts", {"enabled": True})]


def _verify_by_hand(ok=True):
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=FakeBridge([], verify_ok=ok)):
        return TestClient(fastapi_app).post("/api/engines/xtts/verify")


def test_a_verify_by_hand_clears_a_failed_first_check(events):
    for _ in range(3):
        run_first_start(FakeBridge([_xtts()], verify_ok=False))
    events.clear()

    assert _verify_by_hand().status_code == 200

    assert _shown(_xtts(verified=True, status="ready")) is None
    assert _states_sent(events) == ["cleared"]
    # The next start turns the verified engine on without checking it again.
    bridge = FakeBridge([_xtts(verified=True, status="ready")])
    assert run_first_start(bridge) == {"xtts": "enabled"}
    assert bridge.verify_calls == []


def test_a_verify_by_hand_that_fails_leaves_the_failed_state():
    run_first_start(FakeBridge([_xtts()], verify_ok=False))

    _verify_by_hand(ok=False)

    assert _shown()["state"] == "failed"


def test_a_verify_by_hand_during_the_quit_grace_wins(held_grace):
    entered, release = held_grace
    old = threading.Thread(target=run_first_start, args=(FakeBridge([_xtts()], verify_ok=False),))
    old.start()
    assert entered.wait(timeout=5)

    _verify_by_hand()
    release.set()
    old.join(timeout=5)

    assert _shown() is None
    assert _record() is None


@pytest.mark.parametrize("ok, words", [
    (None, "XTTS (Local) is getting ready. Voices turn on by themselves."),
    (False, "XTTS (Local) couldn't get ready. Voices can't speak yet."),
])
def test_refusals_during_a_first_check_never_say_to_turn_the_engine_on(ok, words):
    from app.api.routers import generation_shared, voices_helpers

    entry = _xtts(display_name="XTTS (Local)", can_enable=False, enablement_message="Verify this engine first.")
    if ok is None:
        first_start._set_state("xtts", "checking")
    else:
        first_start._set_state("xtts", "failed")
    bridge = FakeBridge([entry])
    bridge.is_engine_enabled = lambda _engine_id: False
    with patch.object(generation_shared, "create_voice_bridge", return_value=bridge), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch.object(voices_helpers, "create_voice_bridge", return_value=bridge), \
         patch("app.engines.voice_engines.resolve_profile_engine", return_value="xtts"):
        errors = [
            generation_shared._validate_generation_engines("c", "Voice", []),
            generation_shared._ensure_engines_enabled(["xtts"]),
        ]
        messages = [json.loads(error.body)["message"] for error in errors]
        messages.append(voices_helpers._engine_off_message("xtts"))

    assert messages == [words] * 3


@pytest.mark.parametrize("record", [{}, {"user_choice": True, "engine_version": "1.0.0"}])
def test_an_engine_that_is_on_is_checked_again_after_an_update(record):
    update_settings({RECORD_KEY: {"version": 1, "engines": {"xtts": record}}})
    bridge = FakeBridge([_xtts(enabled=True, verified=False)])

    run_first_start(bridge)

    assert bridge.verify_calls == ["xtts"]
    assert all(settings == {"enabled": True} for _, settings in bridge.settings_calls)
    assert first_start._is_checking("xtts") is False


def test_an_engine_that_is_on_stops_being_checked_after_repeated_failures():
    failed = {"user_choice": True, "engine_version": "1.0.1", "outcome": "verify_failed",
              "failed_checks": first_start.MAX_FAILED_CHECKS}
    update_settings({RECORD_KEY: {"version": 1, "engines": {"xtts": failed}}})
    bridge = FakeBridge([_xtts(enabled=True, verified=False)])

    assert run_first_start(bridge) == {"xtts": "skip:already_ran"}
    assert bridge.verify_calls == []


def test_an_engine_that_is_on_shows_the_check_it_gets_after_an_update():
    on_but_unchecked = _xtts(enabled=True, verified=False)
    gate = threading.Event()
    bridge = FakeBridge([on_but_unchecked], verify_gate=gate)
    worker = threading.Thread(target=run_first_start, args=(bridge,))
    worker.start()
    try:
        assert bridge.verify_started.wait(timeout=5)
        assert _shown(on_but_unchecked) == {"version": 1, "state": "checking", "error": None}
        assert "getting ready" in first_start.not_ready_message(on_but_unchecked)
    finally:
        gate.set()
        worker.join(timeout=5)

    assert _shown(_xtts(enabled=True, verified=True)) is None


def test_leaving_a_failed_engine_off_hides_its_failed_check_across_restarts(monkeypatch):
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    failed = {"engine_version": "1.0.1", "outcome": "verify_failed", "failed_checks": 1}
    update_settings({RECORD_KEY: {"version": 1, "engines": {"xtts": failed}}})
    assert _shown()["state"] == "failed"
    bridge = FakeBridge([_xtts()])

    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        response = TestClient(fastapi_app).put("/api/engines/xtts/settings", json={"enabled": False})

    assert response.status_code == 200
    assert _shown() is None
    # A restart forgets the in-memory state and reads only the saved record.
    monkeypatch.setattr(first_start, "_states", {})
    assert _shown() is None
    assert run_first_start(bridge) == {"xtts": "skip:user_decided"}
    assert bridge.verify_calls == []
