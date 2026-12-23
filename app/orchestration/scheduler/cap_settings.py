"""Effective per-engine concurrency cap resolution (W-PAR task 007).

Surfaces the parallel-cap toggle as a real Studio setting rather than a
manifest-only field. Follows the same settings-then-env fallback pattern as
``app.orchestration.scheduler.policies.get_priority_mode``.

Parallel rendering is the shipped default (2026-07-05): sequential
single-stream behavior is just the cap=1 case of the same code path, not a
separately maintained mode (INV-1's cap=1 byte-identical guarantee still
holds for anyone who explicitly sets the cap back to 1) — so there is no
reason to ship dark anymore.

Settings
--------
``tts_parallel_cap`` (int, default unset = automatic)
    Global concurrency cap applied to every engine that does not have a more
    specific per-engine override. Still clamped per-engine to that engine's
    manifest ``max_concurrent_workers`` (e.g. Voxtral/Mixed declare 1, so they
    stay sequential regardless of this default). When unset, the live value is
    ``min(2, safe max)`` per engine (``cap_default``), never written to the store. A ``TTS_PARALLEL_CAP`` set by an operator
    is an explicit value outside the hard-limit check and applies as set.

``tts_engine_caps`` (dict[str, int], default ``{}``)
    Per-engine cap overrides, keyed by ``engine_id``. Takes precedence over
    ``tts_parallel_cap`` for that engine.

Environment fallback
---------------------
``TTS_PARALLEL_CAP`` and ``TTS_ENGINE_CAPS`` (JSON dict) are read when the
corresponding setting is absent from the settings store — the same
settings-then-env precedence used by ``TTS_API_PRIORITY`` / ``api_priority_mode``.
A stored ``tts_engine_caps`` map wins even when it is empty (#387 F5): clearing
every override in Settings means "no overrides", not "fall back to the env". The
settings store always materializes the map, so ``TTS_ENGINE_CAPS`` only applies
when the store cannot be read.

A cap read from the store is clamped to the engine's hard limit at admission
(``cap_default``, #286); an env value is an operator value and applies as set.

Precedence for the global cap is settings, then env, then automatic. The store
no longer seeds ``tts_parallel_cap``, so the env var is a real fallback on any
install that has not saved a cap. Raising the cap in a running Studio instance
goes through the Settings API (``update_settings``), not the env var.

Effective cap resolution (INV-5: no engine-ID branching — the same function
runs for every engine_id)
--------------------------------------------------------------------------
``effective_cap = min(requested_cap, manifest_max)``

where ``requested_cap`` is the per-engine override if present, else the
global cap, else 1.  The manifest's ``behavior.max_concurrent_workers`` is
always the ceiling — a Studio setting can only LOWER the cap below the
manifest maximum, never raise it above (INV-5, plugin-author authority).
"""

from __future__ import annotations

import json
import os
from typing import Any, Mapping

DEFAULT_GLOBAL_CAP = 2


def _read_settings() -> dict[str, Any]:
    try:
        from app.db.state import get_settings  # noqa: PLC0415

        return dict(get_settings() or {})
    except Exception:
        return {}


def get_global_parallel_cap(settings: Mapping[str, Any] | None = None) -> int:
    """Return the global ``TTS_PARALLEL_CAP`` (settings, then env, then ``DEFAULT_GLOBAL_CAP``)."""
    resolved_settings = dict(settings) if settings is not None else _read_settings()

    raw = resolved_settings.get("tts_parallel_cap")
    if raw is not None:
        try:
            return max(1, int(raw))
        except (TypeError, ValueError):
            pass

    env_raw = os.environ.get("TTS_PARALLEL_CAP")
    if env_raw is not None:
        try:
            return max(1, int(env_raw))
        except (TypeError, ValueError):
            pass

    return DEFAULT_GLOBAL_CAP


def is_global_cap_explicit(settings: Mapping[str, Any] | None = None) -> bool:
    """True when a readable global cap is set in settings or the environment."""
    resolved_settings = dict(settings) if settings is not None else _read_settings()
    for raw in (resolved_settings.get("tts_parallel_cap"), os.environ.get("TTS_PARALLEL_CAP")):
        if raw is None:
            continue
        try:
            int(raw)
        except (TypeError, ValueError):
            continue
        return True
    return False


def get_engine_caps(settings: Mapping[str, Any] | None = None) -> dict[str, int]:
    """Return the per-engine cap override map (settings, then env, then ``{}``)."""
    resolved_settings = dict(settings) if settings is not None else _read_settings()

    raw = resolved_settings.get("tts_engine_caps")
    if isinstance(raw, dict):
        # Empty counts: a cleared map beats TTS_ENGINE_CAPS (#387 F5).
        return _coerce_engine_caps(raw)

    env_raw = os.environ.get("TTS_ENGINE_CAPS")
    if env_raw:
        try:
            parsed = json.loads(env_raw)
        except (TypeError, ValueError):
            parsed = None
        if isinstance(parsed, dict):
            return _coerce_engine_caps(parsed)

    return {}


def is_cap_saved(engine_id: str, settings: Mapping[str, Any] | None = None) -> bool:
    """True when the cap that applies to ``engine_id`` is a value stored in settings.

    False for an env value (``TTS_ENGINE_CAPS`` / ``TTS_PARALLEL_CAP``) and for the
    automatic default. Only a saved cap is clamped to the hard limit at admission (#286).
    """
    resolved_settings = dict(settings) if settings is not None else _read_settings()
    stored_caps = resolved_settings.get("tts_engine_caps")
    if isinstance(stored_caps, dict):
        if engine_id in _coerce_engine_caps(stored_caps):
            return True
    elif engine_id in get_engine_caps(resolved_settings):
        return False  # an env override applies to this engine
    raw = resolved_settings.get("tts_parallel_cap")
    if raw is None:
        return False
    try:
        int(raw)
    except (TypeError, ValueError):
        return False
    return True


def _coerce_engine_caps(raw: Mapping[str, Any]) -> dict[str, int]:
    caps: dict[str, int] = {}
    for key, value in raw.items():
        try:
            caps[str(key)] = max(1, int(value))
        except (TypeError, ValueError):
            continue
    return caps


def resolve_effective_cap(
    *,
    engine_id: str,
    manifest_max: int,
    settings: Mapping[str, Any] | None = None,
    auto_cap: int | None = None,
) -> int:
    """Resolve the effective concurrency cap for ``engine_id``.

    Enforcement order (INV-5 — one code path for every engine_id, no
    engine-ID branching on behavior; ``engine_id`` is used only as a dict key):
    1. Per-engine override (``tts_engine_caps[engine_id]``), if present.
    2. Otherwise the global cap (``tts_parallel_cap`` / ``TTS_PARALLEL_CAP``);
       when neither is set, ``auto_cap`` if given, else ``DEFAULT_GLOBAL_CAP`` (2).
    3. Clamped to ``manifest_max`` (``behavior.max_concurrent_workers``) —
       the manifest is always the ceiling; a Studio setting can only lower
       the effective cap, never raise it above what the plugin author
       declared safe.

    Args:
        engine_id: Concrete engine identifier (used as a dict key only).
        manifest_max: The engine manifest's declared
            ``behavior.max_concurrent_workers`` (≥ 1).
        settings: Optional pre-loaded settings dict (tests / callers that
            already hold a snapshot). When omitted, reads the live settings
            store.
        auto_cap: Value to use when no global cap is explicitly set.

    Returns:
        int: Effective cap, always ``>= 1`` and ``<= manifest_max``.
    """
    resolved_settings = dict(settings) if settings is not None else _read_settings()
    manifest_ceiling = max(1, int(manifest_max))

    engine_caps = get_engine_caps(resolved_settings)
    requested_cap = engine_caps.get(engine_id)
    if requested_cap is None:
        if auto_cap is not None and not is_global_cap_explicit(resolved_settings):
            requested_cap = max(1, int(auto_cap))
        else:
            requested_cap = get_global_parallel_cap(resolved_settings)

    return max(1, min(requested_cap, manifest_ceiling))
