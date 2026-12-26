"""The fixed-/tmp write guard records what it should and nothing else."""
from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from tests import fixed_tmp_guard as guard

ALLOWED = ("/private/tmp/sandbox/",)


@pytest.fixture
def recorded():
    guard.fixed_tmp_writes.clear()
    yield guard.fixed_tmp_writes
    guard.fixed_tmp_writes.clear()


@pytest.mark.parametrize(
    "event, args",
    [
        ("open", ("/tmp/x.db", "w", 0)),
        ("open", ("/tmp/x.db", "r+", 0)),
        ("open", ("/tmp/x.db", None, os.O_WRONLY | os.O_CREAT)),
        ("open", (b"/tmp/x.db", "ab", 0)),
        ("open", ("/private/tmp/x.db", "x", 0)),
        ("sqlite3.connect", ("/tmp/x.db",)),
        ("sqlite3.connect", ("file:/tmp/x.db?mode=rwc",)),
        ("os.mkdir", ("/tmp/xtts", 0o777, -1)),
        ("os.remove", ("/tmp/x.db", -1)),
        ("os.truncate", ("/tmp/x.db", 0)),
        ("os.rename", ("/var/a", "/tmp/b", -1, -1)),
        ("os.symlink", ("/var/a", "/tmp/link", -1)),
    ],
)
def test_fixed_tmp_writes_are_recorded(recorded, event, args):
    guard.audit(event, args)
    assert len(recorded) == 1 and recorded[0].startswith(event)


@pytest.mark.parametrize(
    "event, args",
    [
        ("open", ("/tmp/x.db", "r", 0)),
        ("open", ("/tmp/x.db", None, os.O_RDONLY)),
        ("open", (3, "w", 0)),
        ("open", ("/var/folders/x.db", "w", 0)),
        ("sqlite3.connect", (":memory:",)),
        ("os.listdir", ("/tmp",)),
    ],
)
def test_reads_and_other_paths_are_not_recorded(recorded, event, args):
    guard.audit(event, args)
    assert recorded == []


def test_system_temp_under_private_tmp_is_allowed_by_both_spellings():
    allowed = guard._temp_prefixes("/private/tmp/sandbox")
    assert not guard.is_fixed_tmp("/private/tmp/sandbox/pytest-1/x.db", allowed)
    assert not guard.is_fixed_tmp("/tmp/sandbox/pytest-1/x.db", allowed)
    assert guard.is_fixed_tmp("/tmp/other.db", allowed)


def test_bad_audit_args_never_raise(recorded):
    guard.audit("open", ())
    assert recorded == []


@pytest.mark.skipif(not guard.GUARD_ACTIVE, reason="system temp dir is /tmp")
def test_installed_hook_sees_a_real_sqlite_connect(recorded, monkeypatch):
    path = "/tmp/abf-fixed-tmp-guard-probe.db"
    try:
        sqlite3.connect(path).close()
        assert any(path in w for w in recorded)
    finally:
        if os.path.exists(path):
            os.remove(path)
        recorded.clear()


# #587: a sys.settrace made while another thread is inside sys.settrace's audit
# event failed (CPython 3.11's process-wide "being installed" flag; see
# fixed_tmp_guard). Coverage makes one in every new thread's bootstrap ("start")
# and one from inside the thread's first frame ("call"). The race is forced, not
# waited for: the "holder" thread's audit hook blocks inside that window until
# the other side has made its call. Runs in a child interpreter because an audit
# hook can never be removed from the process that adds it.
_TRACE_RACE_SCRIPT = """
import sys, threading
sys.path.insert(0, sys.argv[1])
from tests import fixed_tmp_guard
if sys.argv[2] == "retry":
    fixed_tmp_guard.retry_trace_installs()
scenario = sys.argv[3]

holding, release = threading.Event(), threading.Event()

def hook(event, args):
    if event == "sys.settrace" and threading.current_thread().name == "holder":
        holding.set()
        release.wait(10)

sys.addaudithook(hook)
if scenario == "start":
    threading.settrace(lambda frame, event, arg: None)
    holder = threading.Thread(target=lambda: None, name="holder")
else:
    holder = threading.Thread(target=lambda: sys.settrace(None), name="holder")
holder.start()
assert holding.wait(10), "holder never reached the settrace audit event"

ran = threading.Event()
if scenario == "start":
    starter = threading.Thread(target=ran.set, name="starter")
    starter.start()
    starter.join(10)
else:
    try:
        sys.settrace(None)
        ran.set()
    except RuntimeError as exc:
        print(exc, file=sys.stderr)
release.set()
holder.join(10)
print("RAN" if ran.is_set() else "DIED")
"""


def _run_trace_race(mode: str, scenario: str):
    root = str(Path(__file__).resolve().parents[1])
    return subprocess.run(
        [sys.executable, "-c", _TRACE_RACE_SCRIPT, root, mode, scenario],
        capture_output=True, text=True, timeout=60,
    )


@pytest.mark.skipif(sys.version_info >= (3, 12), reason="the trace-install race is CPython 3.11 only")
@pytest.mark.parametrize("scenario", ["start", "call"])
def test_trace_install_during_another_threads_install_still_goes_through(scenario):
    # Without the retry the race is real on this interpreter.
    bare = _run_trace_race("bare", scenario)
    assert bare.stdout.strip() == "DIED", bare.stdout + bare.stderr
    assert "another trace function is being installed" in bare.stderr

    fixed = _run_trace_race("retry", scenario)
    assert fixed.stdout.strip() == "RAN", fixed.stdout + fixed.stderr
