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

_RUNNABLE_STATUSES = frozenset({"ready", "unverified"})

# Held across "has the user chosen?" plus the switch-on, and across the settings
# route's save plus its record, so a user's switch never lands in between.
_choice_lock = threading.Lock()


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


def record_user_enable_choice(engine_id: str, enabled: bool) -> None:
    """Remember that the user switched an engine on or off, so first start leaves it alone."""
    if not is_valid_engine_id(engine_id):
        return

    def _set(entry: dict[str, Any]) -> dict[str, Any]:
        entry["user_choice"] = bool(enabled)
        return entry

    _update_engine_entry(engine_id, _set)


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


def _first_start_one(bridge: Any, entry: dict[str, Any], record: dict[str, Any]) -> str:
    engine_id = str(entry.get("engine_id") or "")
    engine_version = str(entry.get("version") or "")
    stored = record["engines"].get(engine_id, {})

    if "user_choice" in stored:
        return "skip:user_decided"
    if stored.get("engine_version") == engine_version and not (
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

    if not entry.get("verified"):
        logger.info("First start: verifying %s in the background.", engine_id)
        result = bridge.verify_engine(engine_id)
        if not (isinstance(result, dict) and result.get("ok")):
            error = result.get("error") if isinstance(result, dict) else None
            logger.warning("First start: %s failed verification and stays off: %s", engine_id, error)
            time.sleep(QUIT_GRACE_SECONDS)
            _record_outcome(engine_id, engine_version, OUTCOME_VERIFY_FAILED)
            return OUTCOME_VERIFY_FAILED

    with _choice_lock:
        if "user_choice" in _read_record()["engines"].get(engine_id, {}):
            # The user switched it while the verify ran; their choice stands.
            return "skip:user_decided"
        bridge.update_engine_settings(engine_id, {"enabled": True})
        _record_outcome(engine_id, engine_version, OUTCOME_ENABLED)
    logger.info("First start: %s verified and turned on.", engine_id)
    return OUTCOME_ENABLED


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
        engine_id = str(entry["engine_id"])
        try:
            results[engine_id] = _first_start_one(bridge, entry, record)
        except Exception:
            # Nothing recorded, so the next start tries again.
            logger.warning("First start: %s could not be verified or turned on.", engine_id, exc_info=True)
            results[engine_id] = "error"
    return results


def start_first_start_thread(bridge_factory: Callable[[], Any] | None = None) -> threading.Thread:
    """Run ``run_first_start`` on a daemon thread and return at once."""

    def _target() -> None:
        try:
            if bridge_factory is None:
                from app.engines.bridge import create_voice_bridge  # noqa: PLC0415

                bridge = create_voice_bridge()
            else:
                bridge = bridge_factory()
            run_first_start(bridge)
        except Exception:
            logger.warning("First start: the background check failed.", exc_info=True)

    thread = threading.Thread(target=_target, name=THREAD_NAME, daemon=True)
    thread.start()
    return thread
