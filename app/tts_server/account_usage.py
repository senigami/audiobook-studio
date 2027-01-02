"""Account usage: an engine that declares ``account_usage`` says how much allowance is left.

Optional and additive (plugin-contract.md, SDK 1.8). Everything the engine
answers is validated here before it leaves the TTS Server, so the UI only ever
sees numbers and short plain strings.
"""

from __future__ import annotations

import dataclasses
import logging
import math
import re
import time
import uuid
from typing import Any, Callable

from fastapi import APIRouter, HTTPException

from app.tts_server.settings_store import load_settings

logger = logging.getLogger(__name__)

FEATURE = "account_usage"
ANSWER_VERSION = 1
UNAVAILABLE = "The engine could not check its allowance."
NOT_OFFERED = "This engine does not report account usage."

_UNIT_RE = re.compile(r"^[a-z][a-z ]{0,23}$")
_PLAN_MAX = 40
# Far past any real count or date; refuses an engine's nonsense before the UI formats it.
_MAX_COUNT = 10**15
_MAX_UNIX = 4_102_444_800.0  # 2100-01-01


class AccountUsageNotOffered(Exception):
    """The engine does not declare the feature or does not implement the method."""


class AccountUsageInvalid(ValueError):
    """The engine answered something that is not an account usage answer."""


def _http_status(exc: Exception) -> int | None:
    """The status code a vendor's HTTP error carries, when it carries one."""
    for source in (exc, getattr(exc, "response", None)):
        status = getattr(source, "status_code", None)
        if isinstance(status, int):
            return status
    return None


def offers_account_usage(plugin: Any) -> bool:
    features = (getattr(plugin, "manifest", None) or {}).get("behavior", {}).get("features") or []
    return FEATURE in features and callable(getattr(plugin.engine, "account_usage", None))


def _count(value: Any, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise AccountUsageInvalid(f"{name} is not a number")
    if value < 0 or value > _MAX_COUNT:
        raise AccountUsageInvalid(f"{name} is out of range")
    return int(value)


def _unix(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return float(value) if 0 < value < _MAX_UNIX else None


def _plan(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    clean = "".join(ch for ch in value if ch.isalnum() or ch in " -_.").strip()[:_PLAN_MAX].strip()
    return clean or None


def clean_account_usage(raw: Any, *, now: float | None = None) -> dict[str, Any] | None:
    """Return the validated answer, ``None`` for "nothing to report", or raise ``AccountUsageInvalid``."""
    if raw is None:
        return None
    if dataclasses.is_dataclass(raw) and not isinstance(raw, type):
        raw = dataclasses.asdict(raw)
    if not isinstance(raw, dict):
        raise AccountUsageInvalid("answer is not an object")
    if raw.get("version", ANSWER_VERSION) != ANSWER_VERSION:
        raise AccountUsageInvalid("unsupported answer version")
    unit = raw.get("unit", "characters")
    if not isinstance(unit, str) or not _UNIT_RE.match(unit):
        raise AccountUsageInvalid("unit is not plain lowercase words")
    limit = raw.get("limit")
    resets_at = _unix(raw.get("resets_at"))
    starts = _unix(raw.get("period_starts_at"))
    return {
        "version": ANSWER_VERSION,
        "used": _count(raw.get("used"), "used"),
        "limit": None if limit is None else _count(limit, "limit"),
        "unit": unit,
        "resets_at": resets_at,
        "period_starts_at": starts if starts and resets_at and starts < resets_at else None,
        "plan": _plan(raw.get("plan")),
        "fetched_at": _unix(raw.get("fetched_at")) or (time.time() if now is None else now),
    }


def read_account_usage(plugin: Any, settings: dict[str, Any]) -> dict[str, Any] | None:
    if not offers_account_usage(plugin):
        raise AccountUsageNotOffered(plugin.engine_id)
    return clean_account_usage(plugin.engine.account_usage(settings))


def build_router(plugin_by_id: Callable[[str], Any]) -> APIRouter:
    router = APIRouter()

    @router.get("/engines/{engine_id}/usage")
    def get_engine_usage(engine_id: str) -> dict[str, Any]:
        """A plain ``def`` so FastAPI runs the engine's network call in its threadpool."""
        plugin = plugin_by_id(engine_id)
        try:
            usage = read_account_usage(plugin, load_settings(plugin.plugin_dir))
        except AccountUsageNotOffered:
            raise HTTPException(status_code=404, detail=NOT_OFFERED) from None
        except Exception as exc:
            # The engine's own text may hold the account or its key, so neither
            # it nor the traceback is logged or returned.
            correlation_id = uuid.uuid4().hex[:12]
            logger.error(
                "Reading account usage failed for engine %s: %s, HTTP status %s [correlation_id=%s]",
                engine_id, type(exc).__name__, _http_status(exc), correlation_id,
            )
            raise HTTPException(
                status_code=502,
                detail={"code": "usage_unavailable", "message": UNAVAILABLE, "correlation_id": correlation_id},
            ) from None
        return {"engine_id": engine_id, "usage": usage}

    return router
