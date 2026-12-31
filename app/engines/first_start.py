"""Verify and turn on the bundled engines at first start (#635, ADR-0016).

After a fresh install or an upgrade, a bundled engine such as XTTS starts
unverified and off, so nothing renders until the user finds the Engines page.
At first start Studio verifies each engine in ``FIRST_START_ENGINE_IDS`` in the
background and turns it on when the check passes. It never acts on an engine the
user has switched on or off, and it runs once per engine version, so an upgrade
runs it again and an ordinary restart does not. A failed check runs again at the
next start, up to ``MAX_FAILED_CHECKS`` times, because the user may have been
offline while the model was downloading. Quitting Studio is not a failure: a
check only counts as failed if Studio is still running a little later.

What has happened is kept in the ``engine_first_start`` Studio setting::

    {"version": 1,
     "engines": {"<engine_id>": {"user_choice": false,
                                 "engine_version": "1.0.1",
                                 "outcome": "enabled",
                                 "failed_checks": 1,
                                 "at": "2026-12-25T12:00:00Z"}}}

While a check runs, or after one failed, the engine lists carry
``first_start: {"version": 1, "state": "checking" | "failed", "error": ...}``.
That state lives in memory here; every change is announced on ``system.events``.

Importing this module starts nothing; ``app.core.boot`` starts the thread.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Callable

from app.engines.engine_ids import is_first_start_engine, is_valid_engine_id

logger = logging.getLogger(__name__)

RECORD_KEY = "engine_first_start"
RECORD_VERSION = 1
THREAD_NAME = "EngineFirstStart"

OUTCOME_ENABLED = "enabled"
OUTCOME_VERIFY_FAILED = "verify_failed"
OUTCOME_ALREADY_ON = "already_on"
OUTCOME_USER_OFF = "user_off"

MAX_FAILED_CHECKS = 3

# Quitting kills the engine process first, so the check fails just before Studio
# itself stops. This thread is a daemon, so it never gets past this wait then.
QUIT_GRACE_SECONDS = 30

STATE_VERSION = 1
STATE_CHECKING = "checking"
STATE_FAILED = "failed"

# The first verify can include a model download of several gigabytes. The thread
# is a daemon and holds no lock while it waits, so a long limit costs nothing.
CHECK_TIMEOUT_SECONDS = 2 * 60 * 60

_RUNNABLE_STATUSES = frozenset({"ready", "unverified"})

# Held across "has the user chosen?" plus the switch-on, and across the settings
# route's save plus its record, so a user's switch never lands in between.
_choice_lock = threading.Lock()


# Guards ``_states`` and ``_tokens``; nothing else is locked or read while it is held.
_state_lock = threading.Lock()
_states: dict[str, dict[str, Any]] = {}
# The newest check per engine. An older one still waiting out its quit grace
# must not overwrite what happened after it.
_tokens: dict[str, int] = {}


def user_choice_guard() -> threading.Lock:
    """The lock the settings route holds while it saves and records an on/off switch."""
    return _choice_lock


class FirstStartRecordError(ValueError):
    """The stored record has a version or shape this Studio does not read."""


def parse_record(raw: Any) -> dict[str, Any]:
    """Validate the stored record. Missing or null is an empty version 1 record."""
    if raw is None:
        return {"version": RECORD_VERSION, "engines": {}}
    if not isinstance(raw, dict):
        raise FirstStartRecordError(f"{RECORD_KEY} must be an object, not {type(raw).__name__}")
    if raw.get("version") != RECORD_VERSION:
        raise FirstStartRecordError(f"{RECORD_KEY} version {raw.get('version')!r} is not {RECORD_VERSION}")
    engines = raw.get("engines", {})
    if not isinstance(engines, dict) or not all(isinstance(v, dict) for v in engines.values()):
        raise FirstStartRecordError(f"{RECORD_KEY}.engines must map engine ids to objects")
    return {"version": RECORD_VERSION, "engines": {str(k): dict(v) for k, v in engines.items()}}


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _update_engine_entry(engine_id: str, mutate: Callable[[dict[str, Any]], dict[str, Any] | None]) -> bool:
    """Apply ``mutate`` to one engine's entry under the state lock.

    Returns False, storing nothing, when the stored record cannot be read.
    """
    from app.db.state import update_setting_entry  # noqa: PLC0415

    def _apply(raw: Any) -> dict[str, Any] | None:
        try:
            record = parse_record(raw)
        except FirstStartRecordError:
            logger.warning("First start: the stored %s record is unreadable; leaving it as it is.", RECORD_KEY)
            return None
        entry = mutate(dict(record["engines"].get(engine_id, {})))
        if entry is None:
            return None
        record["engines"][engine_id] = entry
        return record

    return update_setting_entry(RECORD_KEY, _apply) is not None


def _announce(engine_id: str, state: str) -> None:
    """Nudge open pages to fetch the engine list again."""
    try:
        from app.api.contracts.events import build_system_event  # noqa: PLC0415
        from app.api.ws import broadcast_studio_event  # noqa: PLC0415

        broadcast_studio_event(build_system_event(
            "system_event",
            "Engine first start changed.",
            {"version": STATE_VERSION, "kind": "engine_first_start", "engineId": engine_id, "state": state},
        ))
    except Exception:
        logger.warning("First start: could not announce the change for %s.", engine_id, exc_info=True)


def _set_state(engine_id: str, state: str, error: str | None = None) -> None:
    with _state_lock:
        _states[engine_id] = {"state": state, "error": error}
    _announce(engine_id, state)


def _clear_state(engine_id: str) -> bool:
    with _state_lock:
        return _states.pop(engine_id, None) is not None


def _claim(engine_id: str) -> int:
    """Make this the newest check; every earlier one stops counting."""
    with _state_lock:
        _tokens[engine_id] = _tokens.get(engine_id, 0) + 1
        return _tokens[engine_id]


def _claim_idle(engine_id: str, *, show: bool = True) -> int | None:
    """Claim the check unless one is running, and show it as checking in the same step.

    Call with ``_choice_lock`` held, so a manual verify cannot land in between.
    """
    if _is_checking(engine_id):
        return None
    token = _claim(engine_id)
    if show:
        _set_state(engine_id, STATE_CHECKING)
    return token


def _is_newest(engine_id: str, token: int) -> bool:
    with _state_lock:
        return _tokens.get(engine_id) == token


def _is_checking(engine_id: str) -> bool:
    with _state_lock:
        return _states.get(engine_id, {}).get("state") == STATE_CHECKING


def _stored_failure(entry: dict[str, Any]) -> bool:
    """True when an earlier run left this engine version failed and the user has not chosen."""
    try:
        stored = _read_record()["engines"].get(str(entry["engine_id"]), {})
    except FirstStartRecordError:
        return False
    return "user_choice" not in stored and _failed_checks(stored, str(entry.get("version") or "")) > 0


def _state_for(entry: dict[str, Any]) -> dict[str, Any] | None:
    if not is_first_start_engine(entry.get("engine_id")) or (entry.get("enabled") and entry.get("verified")):
        return None
    with _state_lock:
        current = _states.get(str(entry["engine_id"]))
    if current is None:
        # An engine that is on shows only a check from this run: after an update
        # it is checked again, and refuses every line until that passes.
        if entry.get("enabled") or not _stored_failure(entry):
            return None
        current = {"state": STATE_FAILED, "error": None}
    return {"version": STATE_VERSION, **current}


def attach_first_start(entries: list[Any]) -> list[Any]:
    """Copies of the engine list entries, each with its ``first_start`` field."""
    return [{**e, "first_start": _state_for(e)} if isinstance(e, dict) else e for e in entries or []]


def not_ready_message(entry: dict[str, Any]) -> str | None:
    """Why a render cannot use this engine yet, in the words the pages show, or None."""
    state = _state_for(entry)
    if state is None:
        return None
    name = entry.get("display_name") or entry.get("engine_id")
    if state["state"] == STATE_CHECKING:
        return f"{name} is getting ready. Voices turn on by themselves."
    return f"{name} couldn't get ready. Voices can't speak yet."


def record_manual_verify(engine_id: str) -> None:
    """A Verify by hand passed, so an earlier failed first check no longer stands."""
    if not is_first_start_engine(engine_id):
        return

    def _forget_failure(entry: dict[str, Any]) -> dict[str, Any] | None:
        if entry.get("outcome") != OUTCOME_VERIFY_FAILED:
            return None
        # As if not run, so the next start turns the verified engine on.
        for key in ("engine_version", "outcome", "failed_checks", "at"):
            entry.pop(key, None)
        return entry

    with _choice_lock:
        if _is_checking(engine_id):
            return  # the running check reports its own result
        _claim(engine_id)
        cleared = _clear_state(engine_id)
        forgotten = _update_engine_entry(engine_id, _forget_failure)
    if cleared or forgotten:
        _announce(engine_id, "cleared")


def record_user_enable_choice(engine_id: str, enabled: bool) -> None:
    """Remember that the user switched an engine on or off, so first start leaves it alone."""
    if not is_valid_engine_id(engine_id):
        return

    def _set(entry: dict[str, Any]) -> dict[str, Any]:
        entry["user_choice"] = bool(enabled)
        return entry

    _update_engine_entry(engine_id, _set)
    if _clear_state(engine_id):
        _announce(engine_id, "enabled" if enabled else "cleared")


def _failed_checks(entry: dict[str, Any], engine_version: str) -> int:
    """How many checks of this engine version have failed so far."""
    if entry.get("engine_version") != engine_version or entry.get("outcome") != OUTCOME_VERIFY_FAILED:
        return 0
    count = entry.get("failed_checks")
    # Records written before the count existed hold one failure.
    return count if isinstance(count, int) and count > 0 else 1


def _record_outcome(engine_id: str, engine_version: str, outcome: str) -> None:
    def _set(entry: dict[str, Any]) -> dict[str, Any]:
        failed = _failed_checks(entry, engine_version)
        entry.update({"engine_version": engine_version, "outcome": outcome, "at": _now()})
        entry.pop("failed_checks", None)
        if outcome == OUTCOME_VERIFY_FAILED:
            entry["failed_checks"] = failed + 1
        return entry

    _update_engine_entry(engine_id, _set)


def _read_record() -> dict[str, Any]:
    from app.db.state import get_settings  # noqa: PLC0415

    return parse_record(get_settings().get(RECORD_KEY))


def _settled_without_check(entry: dict[str, Any], record: dict[str, Any], *, retry: bool) -> str | None:
    """The outcome when this engine needs no check now, or None when it does."""
    engine_id = str(entry.get("engine_id") or "")
    engine_version = str(entry.get("version") or "")
    stored = record["engines"].get(engine_id, {})

    if entry.get("enabled") and not entry.get("verified") and entry.get("status") in _RUNNABLE_STATUSES:
        # On, but its check is gone (an update brings a new engine version), so
        # it refuses every line. Checking it again leaves the switch alone.
        if not retry and _failed_checks(stored, engine_version) >= MAX_FAILED_CHECKS:
            return "skip:already_ran"
        return None
    if "user_choice" in stored:
        return "skip:user_decided"
    if not retry and stored.get("engine_version") == engine_version and not (
        0 < _failed_checks(stored, engine_version) < MAX_FAILED_CHECKS
    ):
        return "skip:already_ran"
    current_settings = entry.get("current_settings")
    if isinstance(current_settings, dict) and current_settings.get("enabled") is False:
        # Switched off before this record existed; only the user writes enabled: false.
        _record_outcome(engine_id, engine_version, OUTCOME_USER_OFF)
        return OUTCOME_USER_OFF
    if entry.get("enabled"):
        _record_outcome(engine_id, engine_version, OUTCOME_ALREADY_ON)
        return OUTCOME_ALREADY_ON
    if str(entry.get("status") or "") not in _RUNNABLE_STATUSES:
        # Not installed or not set up yet: nothing recorded, the next start looks again.
        return "skip:not_ready"
    return None


def _verify_and_turn_on(bridge: Any, entry: dict[str, Any], token: int) -> str:
    engine_id = str(entry["engine_id"])
    engine_version = str(entry.get("version") or "")

    if not entry.get("verified"):
        logger.info("First start: verifying %s in the background.", engine_id)
        result = bridge.verify_engine(engine_id, timeout=CHECK_TIMEOUT_SECONDS)
        if not (isinstance(result, dict) and result.get("ok")):
            error = result.get("error") if isinstance(result, dict) else None
            logger.warning("First start: %s failed verification and stays off: %s", engine_id, error)
            with _choice_lock:
                if _is_newest(engine_id, token) and "user_choice" not in _read_record()["engines"].get(engine_id, {}):
                    # Shown now; the stored record waits out the quit grace below.
                    _set_state(engine_id, STATE_FAILED, str(error) if error else None)
            time.sleep(QUIT_GRACE_SECONDS)
            with _choice_lock:
                if _is_newest(engine_id, token):
                    _record_outcome(engine_id, engine_version, OUTCOME_VERIFY_FAILED)
            return OUTCOME_VERIFY_FAILED

    with _choice_lock:
        if not _is_newest(engine_id, token):
            return "skip:superseded"
        if "user_choice" in _read_record()["engines"].get(engine_id, {}):
            # The user switched it while the verify ran; their choice stands.
            return "skip:user_decided"
        bridge.update_engine_settings(engine_id, {"enabled": True})
        _record_outcome(engine_id, engine_version, OUTCOME_ENABLED)
        _clear_state(engine_id)
    _announce(engine_id, "enabled")
    logger.info("First start: %s verified and turned on.", engine_id)
    return OUTCOME_ENABLED


def _check_engine(
    bridge: Any, entry: dict[str, Any], record: dict[str, Any], *, retry: bool = False, token: int | None = None,
) -> str:
    """One engine's first start. Never raises, and never leaves it shown as checking."""
    engine_id = str(entry["engine_id"])
    outcome = "error"
    try:
        settled = _settled_without_check(entry, record, retry=retry)
        if settled is None and token is None:
            with _choice_lock:
                token = _claim_idle(engine_id, show=not entry.get("verified"))
            if token is None:
                settled = "skip:already_checking"
        outcome = settled if settled is not None else _verify_and_turn_on(bridge, entry, token)
    except Exception:
        # Nothing recorded, so the next start tries again.
        logger.warning("First start: %s could not be verified or turned on.", engine_id, exc_info=True)
    finally:
        if token is not None:
            _end_check(engine_id, outcome, token)
    return outcome


def _end_check(engine_id: str, outcome: str, token: int) -> None:
    if not _is_newest(engine_id, token) or not _is_checking(engine_id):
        return
    if outcome in (OUTCOME_ENABLED, OUTCOME_ALREADY_ON, OUTCOME_USER_OFF, "skip:user_decided"):
        _clear_state(engine_id)
        _announce(engine_id, "cleared")
    else:
        _set_state(engine_id, STATE_FAILED)


def run_first_start(bridge: Any) -> dict[str, str]:
    """Verify and turn on each first-start engine that needs it. Never raises.

    Returns what happened per engine id, for logs and tests.
    """
    try:
        record = _read_record()
    except FirstStartRecordError:
        logger.warning("First start: the stored %s record is unreadable; skipping.", RECORD_KEY, exc_info=True)
        return {}
    try:
        entries = bridge.describe_registry()
    except Exception:
        logger.warning("First start: could not read the engine list; trying again at the next start.", exc_info=True)
        return {}

    results: dict[str, str] = {}
    for entry in entries or []:
        if not isinstance(entry, dict) or not is_first_start_engine(entry.get("engine_id")):
            continue
        results[str(entry["engine_id"])] = _check_engine(bridge, entry, record)
    return results


def _start_thread(run: Callable[[Any], None], bridge_factory: Callable[[], Any] | None,
                  done: Callable[[], None] | None = None) -> threading.Thread:
    def _target() -> None:
        try:
            if bridge_factory is None:
                from app.engines.bridge import create_voice_bridge  # noqa: PLC0415

                bridge = create_voice_bridge()
            else:
                bridge = bridge_factory()
            run(bridge)
        except Exception:
            logger.warning("First start: the background check failed.", exc_info=True)
        finally:
            if done is not None:
                done()

    thread = threading.Thread(target=_target, name=THREAD_NAME, daemon=True)
    thread.start()
    return thread


def start_first_start_thread(bridge_factory: Callable[[], Any] | None = None) -> threading.Thread:
    """Run ``run_first_start`` on a daemon thread and return at once."""
    return _start_thread(run_first_start, bridge_factory)


def retry_first_start(engine_id: str, bridge_factory: Callable[[], Any] | None = None) -> None:
    """Run one engine's check again on a thread; it shows as checking before this returns."""
    if not is_first_start_engine(engine_id):
        return
    with _choice_lock:
        token = _claim_idle(engine_id)
    if token is None:
        return

    def _run(bridge: Any) -> None:
        entry = next(e for e in bridge.describe_registry() if e.get("engine_id") == engine_id)
        _check_engine(bridge, entry, _read_record(), retry=True, token=token)

    _start_thread(_run, bridge_factory, done=lambda: _end_check(engine_id, "error", token))
