"""Which installed plugins have a newer reviewed version.

The reviewed list is ``official_registry.json``. A copy ships with Studio, so a
new plugin version would only show up after a Studio update. Studio therefore
downloads the released copy of that same file from this project's repository,
at most once a day and only when the Engines page asks (or the user presses
Check now). Nothing here runs at import or on a timer.

The download is untrusted until it passes the registry's own rules (owned
repositories, exact commits), each time it is read back.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Callable

from app.engines.official_registry import RegistryError, validate_registry_document, version_tuple

logger = logging.getLogger(__name__)

REMOTE_REGISTRY_URL = (
    "https://raw.githubusercontent.com/senigami/audiobook-studio/main/app/engines/official_registry.json"
)
RECORD_KEY = "plugin_update_check"
RECORD_VERSION = 1
CHECK_INTERVAL_SECONDS = 24 * 60 * 60
FETCH_TIMEOUT_SECONDS = 10.0
MAX_REGISTRY_BYTES = 1024 * 1024


class UpdateCheckError(RuntimeError):
    """The released list could not be downloaded or is not a valid registry."""


def _fetch_remote_registry() -> bytes:
    import httpx  # noqa: PLC0415

    try:
        response = httpx.get(REMOTE_REGISTRY_URL, timeout=FETCH_TIMEOUT_SECONDS, follow_redirects=False)
    except httpx.HTTPError as exc:
        raise UpdateCheckError(f"download failed ({type(exc).__name__})") from exc
    if response.status_code != 200:
        raise UpdateCheckError(f"download answered {response.status_code}")
    if len(response.content) > MAX_REGISTRY_BYTES:
        raise UpdateCheckError("download is too large")
    return response.content


def _read_record() -> dict[str, Any]:
    """The stored record, or an empty one when it is missing or not one this Studio reads."""
    from app.db.state import get_settings  # noqa: PLC0415

    raw = get_settings().get(RECORD_KEY)
    if not isinstance(raw, dict) or raw.get("version") != RECORD_VERSION:
        return {"version": RECORD_VERSION}
    return dict(raw)


def _write_record(record: dict[str, Any]) -> None:
    from app.db.state import update_settings  # noqa: PLC0415

    update_settings({RECORD_KEY: record})


def _timestamp(record: dict[str, Any], key: str) -> float | None:
    value = record.get(key)
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def downloaded_entries() -> list[dict[str, Any]]:
    """The entries of the last good download, or none when there is no valid one."""
    document = _read_record().get("registry")
    if document is None:
        return []
    try:
        return validate_registry_document(document)
    except RegistryError:
        logger.warning("The stored plugin list is not valid; using the one shipped with Studio.")
        return []


def check_is_due(now: float | None = None) -> bool:
    attempted = _timestamp(_read_record(), "attempted_at")
    now = time.time() if now is None else now
    return attempted is None or now - attempted >= CHECK_INTERVAL_SECONDS or attempted > now


def check_for_updates(
    *, force: bool = False, fetch: Callable[[], bytes] | None = None, now: float | None = None
) -> bool:
    """Download the released list when a check is due (or ``force``). Returns whether it downloaded.

    A failed attempt also counts for the day, so being offline does not mean a
    download on every page open; the last good list is kept.
    """
    now = time.time() if now is None else now
    if not force and not check_is_due(now):
        return False
    record = _read_record()
    record["attempted_at"] = now
    try:
        document = json.loads((fetch or _fetch_remote_registry)())
        validate_registry_document(document)
    except (UpdateCheckError, RegistryError, ValueError) as exc:
        logger.warning("Plugin update check failed: %s", exc)
        record["failed"] = True
        _write_record(record)
        return False
    record.update({"checked_at": now, "registry": document, "failed": False})
    _write_record(record)
    return True


def available_updates(installed: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One item per installed engine whose reviewed version is above the installed one."""
    from app.engines.official_registry import entries_for_this_system, get_official_registry  # noqa: PLC0415

    by_id = {entry["id"]: entry for entry in entries_for_this_system(get_official_registry())}
    updates = []
    for engine in installed:
        if not isinstance(engine, dict):
            continue
        entry = by_id.get(f"tts_{engine.get('engine_id')}")
        have = version_tuple(engine.get("version"))
        if entry is None or have is None or (version_tuple(entry["version"]) or have) <= have:
            continue
        updates.append(
            {
                "engine_id": engine["engine_id"],
                "name": entry["name"],
                "installed_version": engine["version"],
                "available_version": entry["version"],
                "whats_new": entry.get("whats_new") or "",
            }
        )
    return updates


def update_status(installed: list[dict[str, Any]]) -> dict[str, Any]:
    """What the Engines page shows: the updates, and when the list was last checked."""
    record = _read_record()
    return {
        "status_version": 1,
        "updates": available_updates(installed),
        "checked_at": _timestamp(record, "checked_at"),
        "last_check_failed": bool(record.get("failed")),
    }


def update_source(engine_id: str, installed: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The registry entry to update ``engine_id`` to, or None when it has no newer reviewed version."""
    from app.engines.official_registry import entries_for_this_system, get_official_registry  # noqa: PLC0415

    if not any(item["engine_id"] == engine_id for item in available_updates(installed)):
        return None
    entries = entries_for_this_system(get_official_registry())
    return next((e for e in entries if e["id"] == f"tts_{engine_id}"), None)
