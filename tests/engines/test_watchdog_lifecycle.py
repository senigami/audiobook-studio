"""TTS Server watchdog lifecycle: manual restart, first-spawn retry, stop.

Only the process boundary is faked (``subprocess.Popen``, the HTTP client and
the runtime marker files). The watchdog thread, its Events and the restart
schedule are the real ones.
"""

from __future__ import annotations

import io
import threading

import pytest

from app.engines import watchdog as wd_mod
from app.engines.watchdog import TtsServerWatchdog, WatchdogError

_WAIT = 10.0  # upper bound only; every wait below returns as soon as its Event is set


class FakeProc:
    """A subprocess whose stdout announces READY and which stays alive until stopped."""

    _next_pid = 4000

    def __init__(self, ready: bool = True) -> None:
        FakeProc._next_pid += 1
        self.pid = FakeProc._next_pid
        self.returncode: int | None = None
        self.stdin = io.StringIO()
        self.stdout = io.StringIO("READY:7862\n" if ready else "")
        self.stderr = io.StringIO("")

    def poll(self):
        return self.returncode

    def terminate(self) -> None:
        self.returncode = -15

    def kill(self) -> None:
        self.returncode = -9

    def wait(self, timeout=None):
        return self.returncode


class FakeClient:
    def __init__(self, *_args, **_kwargs) -> None:
        pass

    def ping(self) -> bool:
        return True


@pytest.fixture
def process_boundary(monkeypatch):
    """Patch Popen, the client and marker files; expose the spawned fakes."""
    spawned: list[FakeProc] = []
    spawn_attempts = {"count": 0, "fail_first": 0, "silent_attempt": 0}
    silent_proc_started = threading.Event()
    spawn_succeeded_event = threading.Event()

    def fake_popen(*_args, **_kwargs):
        spawn_attempts["count"] += 1
        if spawn_attempts["count"] <= spawn_attempts["fail_first"]:
            raise OSError("simulated spawn failure")
        silent = spawn_attempts["count"] == spawn_attempts["silent_attempt"]
        proc = FakeProc(ready=not silent)
        if silent:
            silent_proc_started.set()
            return proc
        spawned.append(proc)
        spawn_succeeded_event.set()
        return proc

    monkeypatch.setattr(wd_mod.subprocess, "Popen", fake_popen)
    monkeypatch.setattr(wd_mod, "TtsClient", FakeClient)
    monkeypatch.setattr(wd_mod, "write_tts_server_runtime_marker", lambda **_kw: None)
    monkeypatch.setattr(wd_mod, "clear_tts_server_runtime_marker", lambda: None)
    monkeypatch.setattr(wd_mod, "_RESTART_COOLDOWN", 0.0)
    monkeypatch.setattr(wd_mod, "_global_watchdog", None)

    class Boundary:
        procs = spawned
        attempts = spawn_attempts
        spawn_succeeded = spawn_succeeded_event
        silent_started = silent_proc_started

    yield Boundary
    wd_mod.stop_watchdog()


def _new_watchdog(tmp_path) -> TtsServerWatchdog:
    return TtsServerWatchdog(server_script=tmp_path / "tts_server.py", plugins_dir=tmp_path)


def test_manual_restart_brings_the_server_back(process_boundary, tmp_path):
    """restart() while the old loop thread is alive must end with a running server."""
    wd = _new_watchdog(tmp_path)
    wd.start()
    try:
        first_thread = wd._thread
        assert first_thread is not None and first_thread.is_alive()

        wd.restart()

        assert len(process_boundary.procs) == 2, "restart must spawn a second server process"
        assert wd._process is process_boundary.procs[1]
        assert wd._process.poll() is None, "the restarted server must be running"
        assert process_boundary.procs[0].returncode is not None, "the old server must be stopped"
        assert wd._thread is not first_thread and wd._thread.is_alive()
        assert not first_thread.is_alive(), "the old loop thread must have exited"
    finally:
        wd.stop()


def test_first_spawn_failure_is_retried_and_watchdog_is_registered(process_boundary):
    """A failed first spawn leaves a registered watchdog that retries until it is up."""
    process_boundary.attempts["fail_first"] = 1

    with pytest.raises(WatchdogError):
        wd_mod.start_watchdog(plugins_dir=None)

    registered = wd_mod._global_watchdog
    assert registered is not None, "the watchdog must be registered before the first-spawn error is raised"

    assert process_boundary.spawn_succeeded.wait(_WAIT), "the retry never produced a running server"
    assert process_boundary.attempts["count"] == 2, "exactly one failed attempt then one retry"
    assert registered._process is process_boundary.procs[0]
    assert registered._process.poll() is None


def test_stop_terminates_the_server_and_loop(process_boundary, tmp_path):
    wd = _new_watchdog(tmp_path)
    wd.start()
    proc = wd._process
    thread = wd._thread

    wd.stop()

    assert proc.returncode is not None
    assert thread is not None and not thread.is_alive()


def test_restart_during_a_stuck_retry_leaves_the_circuit_closed(process_boundary, tmp_path):
    """A retry aborted by restart() must not open the circuit and strand the new loop."""
    process_boundary.attempts["fail_first"] = 1
    process_boundary.attempts["silent_attempt"] = 2  # the retry never prints READY
    wd = _new_watchdog(tmp_path)
    with pytest.raises(WatchdogError):
        wd.start()
    try:
        assert process_boundary.silent_started.wait(_WAIT)

        wd.restart()

        assert not wd.is_circuit_open()
        assert process_boundary.spawn_succeeded.wait(_WAIT)
        assert wd._process is process_boundary.procs[0]
        assert wd._process.poll() is None
    finally:
        wd.stop()


def test_stop_racing_a_spawn_leaves_no_running_child(process_boundary, tmp_path, monkeypatch):
    """stop() landing between Popen and the process assignment must not orphan the child."""
    wd = _new_watchdog(tmp_path)
    children: list[FakeProc] = []

    def popen_then_stop(*_args, **_kwargs):
        proc = FakeProc()
        children.append(proc)
        # Deterministic interleaving: the whole of stop() runs while this
        # spawn is between Popen returning and the process being recorded.
        wd.stop()
        return proc

    monkeypatch.setattr(wd_mod.subprocess, "Popen", popen_then_stop)

    with pytest.raises(WatchdogError):
        wd._spawn()

    assert len(children) == 1
    assert children[0].poll() is not None, "the child spawned during stop() must be terminated"
    assert wd._process is None
