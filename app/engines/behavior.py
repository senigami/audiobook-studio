"""Plugin-declared behavior helpers for engine-specific policy.

App code should ask what a plugin declares instead of branching on concrete
engine ids. This module intentionally stays small while plugin metadata owns
the engine-specific policy.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Mapping

from app.engines.engine_ids import ENGINE_ID_RE


_ENGINE_ID_RE = ENGINE_ID_RE

# Generic text utility defaults (historically in config.py)
DEFAULT_SENT_CHAR_LIMIT = 500
DEFAULT_SAFE_SPLIT_TARGET = 250
DEFAULT_BASELINE_ENGINE_CPS = 16.7

# Engine defaults for manifest fallbacks
DEFAULT_ENGINE_TEXT_CHUNK_LIMIT = 500
DEFAULT_ENGINE_TEXT_SPLIT_TARGET = 450


COMMON_SYNTHESIS_SETTINGS = frozenset(
    {
        "voice_profile_id",
        "voice_profile_dir",
        "voice_asset_id",
        "reference_sample",
        "model",
        "speed",
        "safe_mode",
        "output_format",
    }
)


def normalize_behavior(behavior: Mapping[str, Any] | None) -> dict[str, Any]:
    """Return a predictable behavior mapping from manifest metadata."""
    if not isinstance(behavior, Mapping):
        return {
            "features": [],
            "required_settings": [],
            "setting_aliases": {},
            "synthesis_settings": [],
            "progress_pattern": None,
        }

    features = [
        str(feature).strip()
        for feature in behavior.get("features", [])
        if str(feature).strip()
    ]
    required_settings = _normalize_required_settings(
        behavior.get("required_settings", [])
    )
    raw_aliases = behavior.get("setting_aliases", {})
    aliases = raw_aliases if isinstance(raw_aliases, Mapping) else {}
    setting_aliases = {
        str(source).strip(): str(target).strip()
        for source, target in aliases.items()
        if str(source).strip() and str(target).strip()
    }
    synthesis_settings = [
        str(setting).strip()
        for setting in behavior.get("synthesis_settings", [])
        if str(setting).strip()
    ]
    text_chunk_limit = behavior.get("text_chunk_limit", DEFAULT_ENGINE_TEXT_CHUNK_LIMIT)
    text_split_target = behavior.get("text_split_target", DEFAULT_ENGINE_TEXT_SPLIT_TARGET)

    progress_pattern = behavior.get("progress_pattern")
    if progress_pattern is not None:
        progress_pattern = str(progress_pattern).strip()

    timing_markers = behavior.get("timing_markers")
    if not isinstance(timing_markers, Mapping):
        timing_markers = {}

    return {
        "features": features,
        "required_settings": required_settings,
        "setting_aliases": setting_aliases,
        "synthesis_settings": synthesis_settings,
        "text_chunk_limit": text_chunk_limit,
        "text_split_target": text_split_target,
        "progress_pattern": progress_pattern,
        "timing_markers": timing_markers,
    }


def has_behavior(
    engine_id: str,
    behavior_name: str,
    *,
    behavior: Mapping[str, Any] | None = None,
) -> bool:
    """Return whether an engine declares a behavior feature."""
    normalized = behavior_for_engine(engine_id, behavior=behavior)
    target = str(behavior_name or "").strip()
    return bool(target and target in set(normalized.get("features", [])))


def required_settings_for(
    engine_id: str,
    *,
    behavior: Mapping[str, Any] | None = None,
) -> list[dict[str, str]]:
    """Return required settings declared by the plugin behavior metadata."""
    normalized = behavior_for_engine(engine_id, behavior=behavior)
    return list(normalized.get("required_settings", []))


def setting_aliases_for(
    engine_id: str,
    *,
    behavior: Mapping[str, Any] | None = None,
) -> dict[str, str]:
    """Return setting aliases declared by the plugin behavior metadata."""
    normalized = behavior_for_engine(engine_id, behavior=behavior)
    return dict(normalized.get("setting_aliases", {}))


def extract_engine_settings(
    engine_id: str,
    source: Mapping[str, Any],
    *,
    behavior: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Extract generic synthesis settings plus plugin-declared aliases."""
    normalized = behavior_for_engine(engine_id, behavior=behavior)
    allowed = set(COMMON_SYNTHESIS_SETTINGS)
    allowed.update(str(item) for item in normalized.get("synthesis_settings", []))

    settings: dict[str, Any] = {}
    for key in allowed:
        if key in source:
            settings[key] = source[key]

    aliases = setting_aliases_for(engine_id, behavior=normalized)
    for source_key, target_key in aliases.items():
        if source_key in source and target_key not in settings:
            settings[target_key] = source[source_key]

    return settings


def get_synthesis_settings_allowlist(engine_id: str) -> set[str]:
    """Get the set of allowed synthesis setting keys for an engine."""
    normalized = behavior_for_engine(engine_id)
    allowed = set(COMMON_SYNTHESIS_SETTINGS)
    allowed.update(str(item) for item in normalized.get("synthesis_settings", []))
    # Also include source keys that have aliases
    aliases = setting_aliases_for(engine_id, behavior=normalized)
    allowed.update(aliases.keys())
    return allowed


def behavior_for_engine(
    engine_id: str,
    *,
    behavior: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Resolve normalized behavior metadata for an engine."""
    if behavior is not None:
        return normalize_behavior(behavior)
    return _load_manifest_behavior(engine_id)


def export_capabilities_for(
    engine_id: str,
    *,
    behavior: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Resolve the performance capability fields for an engine.

    The render pipeline reads the ``supports_*`` flags to decide which parts of
    a line's cue travel with its synthesis request, and ``cue_support`` reads
    them to tell the editor. Absent fields declare no capability
    (``export_format=None``, every flag ``False``). Separate from the
    ``has_behavior(engine_id, "ssml_directives")`` gate.
    """
    if behavior is None:
        behavior = _load_full_manifest(engine_id).get("behavior", {})
    if not isinstance(behavior, Mapping):
        behavior = {}

    export_format = behavior.get("export_format")
    if export_format is not None:
        export_format = str(export_format).strip() or None

    return {
        "export_format": export_format,
        "supports_per_span_voice": bool(behavior.get("supports_per_span_voice", False)),
        "supports_emotion_style": bool(behavior.get("supports_emotion_style", False)),
        "supports_prosody": bool(behavior.get("supports_prosody", False)),
        "supports_break": bool(behavior.get("supports_break", False)),
    }


def cue_support(
    behavior: Mapping[str, Any] | None,
    settings_schema: Mapping[str, Any] | None,
    settings: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """Whether an engine, as configured now, acts performance cues.

    ``status`` is ``acts``, ``needs_setting`` or ``none``. ``recommended`` is
    only filled when the setting's schema offers it, so it can be saved.
    """
    behavior = behavior if isinstance(behavior, Mapping) else {}
    result: dict[str, Any] = dict.fromkeys(
        ("status", "setting", "current", "current_label", "recommended", "recommended_label",
         "values", "labels", "default")
    )
    result["unsupported"] = list(behavior.get("cue_unsupported") or [])
    if not any(behavior.get(f"supports_{name}") for name in ("emotion_style", "prosody", "break")):
        return {**result, "status": "none"}
    models = behavior.get("cue_models")
    if not models:
        return {**result, "status": "acts"}
    key = models["setting"]
    prop = ((settings_schema or {}).get("properties") or {}).get(key) or {}
    current = str((settings or {}).get(key) or prop.get("default") or "")
    offered = models["recommended"] in (prop.get("enum") or [])
    return {
        **result,
        "status": "acts" if current in models["values"] else "needs_setting",
        "setting": key,
        "current": current,
        "current_label": (models.get("labels") or {}).get(current) or current,
        # A voice can save its own value, so the editor judges each line with these.
        "values": list(models["values"]),
        "labels": dict(models.get("labels") or {}),
        "default": str(prop.get("default") or ""),
        "recommended": models["recommended"] if offered else None,
        "recommended_label": models["recommended_label"] if offered else None,
    }


def _installed_manifests(plugins_root: Path) -> list[Path]:
    """Manifests of installed engines; dot-prefixed staging folders (``.preview_*``) are not installed."""
    return [m for m in plugins_root.glob("*/manifest.json") if not m.parent.name.startswith(".")]


def clear_manifest_caches() -> None:
    """Forget cached manifests; call after an engine is installed, imported or removed."""
    _load_full_manifest.cache_clear()
    _load_manifest_behavior.cache_clear()


@lru_cache(maxsize=64)
def _load_full_manifest(engine_id: str) -> dict[str, Any]:
    """Load the full manifest payload for an engine.

    Plugin folders are not all named ``tts_<engine_id>`` (e.g.
    ``tts_mixed`` declares engine_id ``mixed``), so after the direct
    path, fall back to matching any plugin manifest's declared engine_id.
    """
    normalized_engine_id = str(engine_id or "").strip().lower()
    if not _ENGINE_ID_RE.match(normalized_engine_id):
        return {}

    from app.core.config import PLUGINS_DIR  # noqa: PLC0415 (read per call so an installed engine is found where it landed)

    plugins_root = Path(PLUGINS_DIR)
    direct_path = plugins_root / f"tts_{normalized_engine_id}" / "manifest.json"
    candidates = [direct_path] if direct_path.is_file() else sorted(_installed_manifests(plugins_root))
    for manifest_path in candidates:
        try:
            payload = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if str(payload.get("engine_id") or "").strip().lower() == normalized_engine_id:
            return payload
    return {}


@lru_cache(maxsize=64)
def _load_manifest_behavior(engine_id: str) -> dict[str, Any]:
    """Load behavior metadata from a local plugin manifest when available."""
    payload = _load_full_manifest(engine_id)
    return normalize_behavior(payload.get("behavior"))


def is_engine_locally_available(engine_id: str) -> bool:
    """Return whether an engine's plugin is locally installed and has a manifest."""
    return bool(_load_full_manifest(engine_id))


def supports_standard_rendering(engine_id: str) -> bool:
    """Return whether an engine supports full-chapter standard rendering."""
    return has_behavior(engine_id, "standard_rendering")


def supports_segment_rendering(engine_id: str) -> bool:
    """Return whether an engine supports individual segment rendering."""
    return has_behavior(engine_id, "segment_rendering")


def supports_bake_rendering(engine_id: str) -> bool:
    """Return whether an engine supports baking segments into a chapter."""
    return has_behavior(engine_id, "bake_rendering")


def supports_mixed_rendering(engine_id: str) -> bool:
    """Return whether an engine can be part of a mixed-voice chapter."""
    return has_behavior(engine_id, "mixed_rendering")


def uses_segment_orchestration(engine_id: str) -> bool:
    """Return whether an engine's standard handler uses segment-based orchestration."""
    return has_behavior(engine_id, "segment_orchestration")





def chapter_queue_engine(resolved_engine: str, mixed_engines: bool) -> str:
    """The engine a chapter job is queued under.

    An engine without segment orchestration would get the whole chapter as one
    request with no per-line voice, so it renders through the mixed fan-out.
    """
    if mixed_engines or not uses_segment_orchestration(resolved_engine):
        return "mixed"
    return resolved_engine


def get_sanitize_categories(
    engine_id: str,
    *,
    behavior: Mapping[str, Any] | None = None,
    persisted_settings: Mapping[str, Any] | None = None,
) -> tuple[str, ...] | None:
    """Return the effective sanitize category list for an engine.

    Resolution order:
      1. Start with the manifest-declared ``sanitize_categories``.
      2. If the engine's persisted settings contain a ``sanitize_overrides``
         dict, intersect: only keep categories where the override value is
         truthy (or absent, defaulting to enabled).
      3. Categories are returned in ``DEFAULT_CATEGORY_ORDER`` order.

    Returns ``None`` when the manifest does not declare ``sanitize_categories``
    (meaning: apply all categories, preserving historical behaviour).
    Returns a tuple of category names (may be empty) after override filtering.

    Args:
        engine_id: Engine identifier.
        behavior: Optional pre-resolved behavior mapping (skips manifest load).
        persisted_settings: Optional already-loaded settings dict.  When
            ``None`` the settings are loaded from disk.
    """
    # sanitize_categories is stored in the raw manifest behavior block;
    # normalize_behavior does not currently pass it through, so we read
    # the raw manifest directly unless a behavior override is supplied.
    if behavior is not None:
        raw_cats = behavior.get("sanitize_categories")
    else:
        payload = _load_full_manifest(engine_id)
        raw_cats = payload.get("behavior", {}).get("sanitize_categories")

    if raw_cats is None:
        return None
    if not isinstance(raw_cats, list):
        return None

    declared: tuple[str, ...] = tuple(str(c) for c in raw_cats)

    # Apply user per-category overrides from persisted engine settings.
    if persisted_settings is None:
        persisted_settings = _load_persisted_settings(engine_id)

    overrides = persisted_settings.get("sanitize_overrides") if persisted_settings else None
    if not overrides or not isinstance(overrides, Mapping):
        # No overrides stored — return declared set unchanged.
        return declared

    # Filter: keep categories that are not explicitly disabled.
    # Unknown keys in overrides are ignored (additive-safe).
    from app.utils.text.textops_cleaning import DEFAULT_CATEGORY_ORDER  # noqa: PLC0415
    effective = tuple(
        cat for cat in DEFAULT_CATEGORY_ORDER
        if cat in declared and overrides.get(cat, True)
    )
    return effective


def _load_persisted_settings(engine_id: str) -> dict[str, Any]:
    """Load persisted engine settings from the plugin data dir.

    Returns an empty dict on any error so callers treat absent settings as
    all-defaults-enabled.
    """
    try:
        from app.tts_server.settings_store import load_settings  # noqa: PLC0415
        from app.core.config import PLUGINS_DIR  # noqa: PLC0415

        # Try the conventional plugin folder name first.
        plugins_root = Path(PLUGINS_DIR)
        plugin_dir = plugins_root / f"tts_{engine_id}"
        if not plugin_dir.is_dir():
            # Fall back: scan for a manifest whose engine_id matches.
            for candidate in sorted(_installed_manifests(plugins_root)):
                try:
                    import json as _json
                    data = _json.loads(candidate.read_text(encoding="utf-8"))
                    if str(data.get("engine_id") or "").strip().lower() == engine_id:
                        plugin_dir = candidate.parent
                        break
                except (OSError, ValueError):
                    continue
            else:
                return {}
        return load_settings(plugin_dir)
    except Exception:
        return {}


def get_text_chunk_limit(engine_id: str) -> int:
    """Return the character limit for text chunks for a given engine."""
    behavior = behavior_for_engine(engine_id)
    return behavior.get("text_chunk_limit", DEFAULT_ENGINE_TEXT_CHUNK_LIMIT)


def get_text_split_target(engine_id: str) -> int:
    """Return the target character count when splitting long sentences."""
    behavior = behavior_for_engine(engine_id)
    return behavior.get("text_split_target", DEFAULT_ENGINE_TEXT_SPLIT_TARGET)


def get_progress_pattern(engine_id: str) -> str | None:
    """Return the regex pattern for parsing progress from an engine's output."""
    behavior = behavior_for_engine(engine_id)
    return behavior.get("progress_pattern")


def get_test_sample_name(engine_id: str) -> str | None:
    """Return the filename of the manifest-declared test sample for an engine."""
    payload = _load_full_manifest(engine_id)
    return payload.get("test_sample")


def parse_engine_progress(engine_id: str, line: str) -> float | None:
    """Parse a progress value from an engine's output line using its declared pattern."""
    pattern_str = get_progress_pattern(engine_id) or r"\[PROGRESS\]\s+([0-9.]+)"

    try:
        # Use a simple regex check. The pattern should contain a named group 'value'
        # or a single capturing group.
        match = re.search(pattern_str, line)
        if not match:
            return None

        # Try named group 'value' first, then first group
        try:
            val_str = match.group("value")
        except (IndexError, KeyError):
            val_str = match.group(1)

        if not val_str:
            return None

        val = float(val_str.strip())
        # If the line contains a percent sign, treat it as a percentage (0-100).
        # This correctly handles 45% -> 0.45 and 1% -> 0.01.
        if "%" in line:
            return max(0.0, min(val / 100.0, 1.0))
        return max(0.0, min(val, 1.0))
    except (TypeError, ValueError, IndexError, re.error):
        return None


def _normalize_required_settings(raw_items: Any) -> list[dict[str, str]]:
    """Normalize required settings from simple strings or richer dicts."""
    items = raw_items if isinstance(raw_items, list) else []
    normalized: list[dict[str, str]] = []
    for item in items:
        if isinstance(item, Mapping):
            name = str(item.get("name") or "").strip()
            message = str(item.get("message") or "").strip()
        else:
            name = str(item or "").strip()
            message = ""
        if name:
            normalized.append({"name": name, "message": message})
    return normalized


DEFAULT_TIMING_MARKERS = {
    "ENGINE_ACTIVITY_STARTED": ["[ENGINE_ACTIVITY_STARTED]"],
    "START_SYNTHESIS": ["[START_SYNTHESIS]"],
    "START_SEGMENT": ["[START_SEGMENT]"],
    "SEGMENT_SAVED": ["[SEGMENT_SAVED]"],
    "CHAPTER_SYNTHESIS_COMPLETE": ["[CHAPTER_SYNTHESIS_COMPLETE]"],
}


def get_timing_markers(engine_id: str) -> dict[str, list[str]]:
    """Return the timing markers configured for this engine, falling back to default values.

    Returns all default categories (with per-engine overrides applied) plus any
    additional non-default categories declared in the engine's manifest
    (e.g. ``MODEL_LOAD_STARTED`` declared only by XTTS).
    """
    behavior = behavior_for_engine(engine_id)
    markers = behavior.get("timing_markers", {})

    result = {}
    # Default categories: apply per-engine override or keep the default pattern list.
    for key, default_vals in DEFAULT_TIMING_MARKERS.items():
        val = markers.get(key, default_vals)
        if isinstance(val, str):
            result[key] = [val]
        elif isinstance(val, list):
            result[key] = [str(v) for v in val]
        else:
            result[key] = default_vals

    # Non-default categories declared by the engine manifest (e.g. MODEL_LOAD_STARTED).
    for key, val in markers.items():
        if key in DEFAULT_TIMING_MARKERS:
            continue  # already handled above
        if isinstance(val, str):
            result[key] = [val]
        elif isinstance(val, list):
            result[key] = [str(v) for v in val]
        # else: malformed entry — skip silently

    return result


def match_timing_marker(engine_id: str, line: str) -> str | None:
    """Check if the log line maps to a normalized timing marker for this engine."""
    markers = get_timing_markers(engine_id)
    for marker_name, patterns in markers.items():
        for pat in patterns:
            if pat in line:
                return marker_name
    return None
