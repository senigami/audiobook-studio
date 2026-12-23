"""The fixed-/tmp write guard records what it should and nothing else."""
from __future__ import annotations

import os
import sqlite3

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
