import json
from typing import Any, Callable, Dict, Optional

from ..engines.voice_engines import normalize_tts_engine, get_default_profile_engine
from .state_helpers import (
    _STATE_LOCK, _load_state_no_lock, _load_state_for_update_no_lock,
    _commit_state_no_lock, _atomic_write_text, get_state_file,
)


def _default_state() -> Dict[str, Any]:
    return {
        "jobs": {},
        "settings": {
            "safe_mode": True,
            "default_engine": get_default_profile_engine(settings={}),
            "enabled_plugins": {},
            "verified_plugins": {},
            "tts_api_enabled": False,
            "tts_api_key": "",
            "tts_api_rate_limit": 10,
            "lan_binding_enabled": False,
            "allowed_hosts": [],
            "api_priority_mode": "studio_first",
            "huggingface_token": "",
            "tts_engine_caps": {},
            "ask_before_resuming_jobs": False,
        },
    }


def _normalize_settings(
    settings: Optional[Dict[str, Any]],
    *,
    incoming_updates: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    defaults = _default_state()["settings"].copy()
    normalized = defaults.copy()
    if settings:
        normalized.update(settings)
    incoming_updates = incoming_updates or {}

    normalized["safe_mode"] = bool(normalized.get("safe_mode", defaults["safe_mode"]))
    normalized["default_engine"] = normalize_tts_engine(normalized.get("default_engine"), settings=normalized)

    # Plugin-specific keys are preserved for plugin discovery logic.

    # Enforce enabled_plugins as the source of truth for plugin enablement.

    # 2. Enforce enabled_plugins as the source of truth for plugin enablement.
    enabled_plugins = normalized.get("enabled_plugins")
    if not isinstance(enabled_plugins, dict):
        enabled_plugins = {}
    else:
        # Copy before mutating: `normalized` shallow-updated from the caller's
        # settings, so this nested dict is shared with the (now cached) input.
        # Mutating it in place (below / required-setting disable) would corrupt
        # the shared state cache. See PERF-1 copy-on-write contract.
        enabled_plugins = dict(enabled_plugins)

    # 3. Check for explicit incoming updates to the plugin map
    if incoming_updates and isinstance(incoming_updates.get("enabled_plugins"), dict):
        enabled_plugins.update(incoming_updates["enabled_plugins"])

    # 4. Ensure required settings are respected for each enabled plugin
    from ..engines.behavior import required_settings_for
    for engine_id, is_enabled in list(enabled_plugins.items()):
        if not is_enabled:
            continue
        requirements = required_settings_for(engine_id)
        for req in requirements:
            setting_name = req["name"]
            val = str(normalized.get(setting_name) or "").strip()
            if not val:
                import logging
                logging.getLogger(__name__).info("Disabling plugin %s due to missing required setting %s", engine_id, setting_name)
                enabled_plugins[engine_id] = False
                break
            else:
                # Cleanup: ensure it's a stripped string in the final settings
                normalized[setting_name] = val

    normalized["enabled_plugins"] = enabled_plugins

    verified_plugins = normalized.get("verified_plugins")
    if not isinstance(verified_plugins, dict):
        verified_plugins = {}
    else:
        # Copy before exposing: same read-only-cache contract as enabled_plugins
        # above — a reader mutating this nested dict would corrupt the shared
        # state cache (PERF-1).
        verified_plugins = dict(verified_plugins)
    normalized["verified_plugins"] = verified_plugins

    # 5. Check if default_engine is still enabled
    if not enabled_plugins.get(normalized["default_engine"], True):
        normalized["default_engine"] = ""

    default_speaker = str(normalized.get("default_speaker_profile") or "").strip()
    if default_speaker:
        normalized["default_speaker_profile"] = default_speaker
    else:
        normalized.pop("default_speaker_profile", None)

    # External TTS API settings
    normalized["tts_api_key"] = str(normalized.get("tts_api_key") or "").strip()
    if settings and "tts_api_enabled" not in settings and normalized["tts_api_key"]:
        # An install that set a key before the switch existed keeps it and stays reachable (#270).
        normalized["tts_api_enabled"] = True
    normalized["tts_api_enabled"] = bool(normalized.get("tts_api_enabled", defaults["tts_api_enabled"]))
    normalized["tts_api_rate_limit"] = int(normalized.get("tts_api_rate_limit", defaults["tts_api_rate_limit"]))
    normalized["lan_binding_enabled"] = bool(normalized.get("lan_binding_enabled", defaults["lan_binding_enabled"]))
    normalized["ask_before_resuming_jobs"] = bool(
        normalized.get("ask_before_resuming_jobs", defaults["ask_before_resuming_jobs"])
    )
    allowed_hosts = normalized.get("allowed_hosts")
    normalized["allowed_hosts"] = (
        [str(h) for h in allowed_hosts] if isinstance(allowed_hosts, list) else []
    )
    normalized["huggingface_token"] = str(normalized.get("huggingface_token") or "").strip()

    priority_mode = str(normalized.get("api_priority_mode") or defaults["api_priority_mode"])
    if priority_mode not in ("studio_first", "equal", "api_first"):
        priority_mode = defaults["api_priority_mode"]
    normalized["api_priority_mode"] = priority_mode

    # Parallel-cap toggle surfaced as a real setting. Unset means
    # automatic: the value is resolved at read time (cap_default) and never
    # written here, so a stored value is only ever the one the user saved.
    # Effective cap is further clamped to each engine's manifest
    # max_concurrent_workers (cap_settings.resolve_effective_cap).
    if "tts_parallel_cap" in normalized:
        try:
            normalized["tts_parallel_cap"] = max(1, int(normalized["tts_parallel_cap"]))
        except (TypeError, ValueError):
            normalized.pop("tts_parallel_cap")  # unreadable value = unset = automatic

    engine_caps = normalized.get("tts_engine_caps")
    if not isinstance(engine_caps, dict):
        engine_caps = {}
    coerced_caps: Dict[str, int] = {}
    for engine_id, cap_value in engine_caps.items():
        try:
            coerced_caps[str(engine_id)] = max(1, int(cap_value))
        except (TypeError, ValueError):
            continue
    normalized["tts_engine_caps"] = coerced_caps

    return normalized




def get_settings() -> Dict[str, Any]:
    with _STATE_LOCK:
        state = _load_state_no_lock()
        raw_settings = state.get("settings", {})
        return _normalize_settings(raw_settings)


def update_settings(updates: dict = None, **kwargs) -> None:
    with _STATE_LOCK:
        state = _load_state_for_update_no_lock()
        state.setdefault("settings", {})

        orig_settings = state["settings"].copy()
        orig_default_engine_present = "default_engine" in orig_settings
        orig_default_engine_val = orig_settings.get("default_engine")

        merged_updates: Dict[str, Any] = {}
        if updates:
            merged_updates.update(updates)
        if kwargs:
            merged_updates.update(kwargs)

        state["settings"].update(merged_updates)
        normalized = _normalize_settings(state["settings"], incoming_updates=merged_updates)

        save_settings = normalized.copy()
        if "default_engine" in merged_updates:
            # User explicitly updated default_engine, so we save the exact new value
            save_settings["default_engine"] = merged_updates["default_engine"]
        elif orig_default_engine_present:
            # Preserve the exact original default_engine value on disk
            save_settings["default_engine"] = orig_default_engine_val
        else:
            # Omit default_engine to prevent persisting inferred default settings
            save_settings.pop("default_engine", None)

        state["settings"] = save_settings
        _commit_state_no_lock(state)


def ensure_tts_api_key(generate) -> str:
    """Return the external-API key, storing ``generate()`` first when there is none.

    The read and the write share one ``_STATE_LOCK`` hold, so a concurrent
    enable, reveal or regenerate can never leave two different keys in play.
    """
    with _STATE_LOCK:
        key = get_settings().get("tts_api_key") or ""
        if not key:
            key = generate()
            update_settings({"tts_api_key": key})
        return key


def set_engine_cap(engine_id: str, cap: Optional[int]) -> None:
    """Merge a single per-engine concurrency cap override (W-PAR task 014).

    Reads the current ``tts_engine_caps`` map and merges in (or removes,
    when ``cap`` is ``None``) exactly the key for ``engine_id`` — unlike a
    raw ``update_settings({"tts_engine_caps": {...}})`` call, which replaces
    the whole map and would silently clobber a concurrent write to a
    different engine's override. The read-merge-write happens under a single
    ``_STATE_LOCK`` acquisition (the lock is reentrant, so the nested
    ``update_settings`` call below is safe) so no other writer's update can
    land in between.

    Args:
        engine_id: Engine identifier to set (or clear) an override for.
        cap: New cap value (coerced to ``>= 1``), or ``None`` to clear the
            override back to the global cap.
    """
    with _STATE_LOCK:
        state = _load_state_no_lock()
        current_caps = state.get("settings", {}).get("tts_engine_caps")
        if isinstance(current_caps, dict):
            current_caps = dict(current_caps)
        else:
            current_caps = {}

        if cap is None:
            current_caps.pop(str(engine_id), None)
        else:
            current_caps[str(engine_id)] = max(1, int(cap))

        update_settings({"tts_engine_caps": current_caps})


def update_setting_entry(key: str, mutate: Callable[[Any], Any]) -> Any:
    """Read one top-level setting, pass a deep copy to ``mutate`` and store what it returns.

    The read and the write share one ``_STATE_LOCK`` hold (the lock is
    reentrant), so two writers of the same key never lose each other's
    change. ``mutate`` returning ``None`` stores nothing. Returns the stored
    value, or ``None`` when nothing was stored.
    """
    import copy

    with _STATE_LOCK:
        state = _load_state_no_lock()
        current = copy.deepcopy(state.get("settings", {}).get(key))
        updated = mutate(current)
        if updated is None:
            return None
        update_settings({key: updated})
        return updated
