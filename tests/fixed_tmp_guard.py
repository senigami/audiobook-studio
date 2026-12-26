"""Record writes to fixed paths under /tmp so the root conftest can fail the test.

A test that writes to a fixed /tmp path collides with the same test running
from another checkout. Only enforceable where the system temp dir is not /tmp
itself; on Linux CI set TMPDIR to the runner temp dir so it runs there too.
"""
from __future__ import annotations

import os
import sys
import tempfile

FIXED_TMP_ROOTS = ("/tmp/", "/private/tmp/")
_PATH_EVENTS = frozenset({"sqlite3.connect", "os.mkdir", "os.remove", "os.rmdir", "os.truncate"})
_PAIR_EVENTS = frozenset({"os.rename", "os.replace", "os.symlink", "os.link"})
_WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC

fixed_tmp_writes: list[str] = []


def _temp_prefixes(system_temp: str) -> tuple[str, ...]:
    prefixes = [system_temp + os.sep]
    if system_temp.startswith("/private/tmp/"):
        prefixes.append(system_temp[len("/private"):] + os.sep)
    return tuple(prefixes)


SYSTEM_TEMP = os.path.realpath(tempfile.gettempdir())
GUARD_ACTIVE = SYSTEM_TEMP not in ("/tmp", "/private/tmp")
_ALLOWED = _temp_prefixes(SYSTEM_TEMP)


def _targets(event: str, args: tuple) -> tuple:
    if event == "open":
        path, mode, flags = args[:3]
        writes = any(c in mode for c in "wax+") if mode is not None else bool(flags & _WRITE_FLAGS)
        return (path,) if writes else ()
    if event == "sqlite3.connect":
        path = args[0]
        if isinstance(path, str) and path.startswith("file:"):
            path = path[len("file:"):].split("?", 1)[0]
        return (path,)
    if event in ("os.rename", "os.replace"):
        return args[:2]
    if event in ("os.symlink", "os.link"):
        return args[1:2]
    return args[:1]


def is_fixed_tmp(path: str, allowed: tuple[str, ...] = _ALLOWED) -> bool:
    path = os.path.abspath(path)
    return path.startswith(FIXED_TMP_ROOTS) and not path.startswith(allowed)


def audit(event: str, args: tuple) -> None:
    if event != "open" and event not in _PATH_EVENTS and event not in _PAIR_EVENTS:
        return
    try:
        for path in _targets(event, args):
            if isinstance(path, (bytes, os.PathLike)):
                path = os.fsdecode(path)
            if isinstance(path, str) and is_fixed_tmp(path):
                fixed_tmp_writes.append(f"{event} {path}")
    except Exception:  # an audit hook that raises would break the call it observes
        pass


# CPython 3.11 guards sys.settrace/sys.setprofile with one process-wide "being
# installed" flag, set BEFORE the sys.settrace audit event and cleared after it.
# A Python audit hook (``audit`` above) runs bytecode inside that window and can
# hand the GIL to another thread, and any sys.settrace that thread makes then
# raises "RuntimeError: Cannot install a trace function while another trace
# function is being installed". Under coverage that is every new thread twice:
# threading's bootstrap installs coverage's tracer (a failure kills the thread
# before its target runs) and that tracer's first call does sys.settrace(None)
# (a failure is raised into the thread's first frame). Either way the target
# never runs, with only a traceback on stderr (#587: a recovery thread that never
# submitted its job). The failing call clears the flag, so one more attempt goes
# through. 3.12 replaced that code; nothing to do there. Coverage's C tracer
# start goes through the C API (PyEval_SetTrace), which this cannot wrap; there
# CPython only reports the error as unraisable and the thread runs on, with no
# coverage for that thread.
_TRACE_RACE = "while another"
_TRACE_INSTALL_ATTEMPTS = 3


def _retrying(install):
    def retried(func) -> None:
        for attempt in range(_TRACE_INSTALL_ATTEMPTS):
            try:
                install(func)
                return
            except RuntimeError as exc:
                if _TRACE_RACE not in str(exc) or attempt == _TRACE_INSTALL_ATTEMPTS - 1:
                    raise

    retried.__wrapped__ = install
    return retried


def retry_trace_installs() -> None:
    """Make sys.settrace/sys.setprofile survive the 3.11 race above."""
    if sys.version_info >= (3, 12) or hasattr(sys.settrace, "__wrapped__"):
        return
    sys.settrace = _retrying(sys.settrace)
    sys.setprofile = _retrying(sys.setprofile)


def install() -> None:
    if GUARD_ACTIVE:
        # The hook opens the race, so the retry goes in with it.
        retry_trace_installs()
        sys.addaudithook(audit)
