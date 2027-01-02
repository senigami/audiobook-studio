"""Per-book audio finishing and export settings.

Stored as versioned JSON in ``finishing.json`` in the book's folder; a book
that has none assembles exactly as it always did.
"""

from __future__ import annotations

import json
import logging
import os
import tempfile
from pathlib import Path
from typing import Any

from app.engines.audio_finishing import SILENCE_TRIM_CHOICES, SILENCE_TRIM_OFF
from app.engines.export_presets import (
    CUSTOM_PRESET,
    DEFAULT_EXPORT_PRESET,
    resolve_export_preset,
    validate_custom_preset,
)

logger = logging.getLogger(__name__)

FINISHING_SETTINGS_VERSION = 1
FINISHING_FILENAME = "finishing.json"


def default_finishing_settings() -> dict[str, Any]:
    return {
        "version": FINISHING_SETTINGS_VERSION,
        "export_preset": DEFAULT_EXPORT_PRESET,
        "custom": None,
        "silence_trim": SILENCE_TRIM_OFF,
        "normalize_loudness": False,
    }


def validate_finishing_settings(data: Any) -> dict[str, Any]:
    """Return clean settings built from ``data`` over the defaults; ValueError on a bad value."""
    if not isinstance(data, dict):
        raise ValueError("Finishing settings must be an object")
    settings = default_finishing_settings()
    preset_id = data.get("export_preset", settings["export_preset"])
    if not isinstance(preset_id, str):
        raise ValueError("export_preset must be a preset id")
    custom = data.get("custom")
    # Resolving checks the id and, for Custom, every option.
    resolve_export_preset(preset_id, custom)
    settings["export_preset"] = preset_id
    settings["custom"] = validate_custom_preset(custom) if (custom is not None or preset_id == CUSTOM_PRESET) else None
    silence_trim = data.get("silence_trim", SILENCE_TRIM_OFF)
    if silence_trim not in SILENCE_TRIM_CHOICES:
        raise ValueError("silence_trim must be one of " + ", ".join(SILENCE_TRIM_CHOICES))
    settings["silence_trim"] = silence_trim
    normalize = data.get("normalize_loudness", False)
    if not isinstance(normalize, bool):
        raise ValueError("normalize_loudness must be true or false")
    settings["normalize_loudness"] = normalize
    return settings


def parse_finishing_settings(raw: str | None) -> dict[str, Any]:
    """Stored settings as clean settings; defaults when absent, unreadable or from another version."""
    if not raw:
        return default_finishing_settings()
    try:
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("version") != FINISHING_SETTINGS_VERSION:
            raise ValueError("unsupported finishing settings version")
        return validate_finishing_settings(data)
    except ValueError:
        logger.warning("Ignoring unreadable finishing settings; using the defaults.")
        return default_finishing_settings()


def _finishing_path(project_id: str) -> Path:
    from app.storage.manager import get_storage_manager  # noqa: PLC0415
    from app.utils.pathing import secure_join_flat  # noqa: PLC0415

    return secure_join_flat(get_storage_manager().get_project_context(project_id).root, FINISHING_FILENAME)


def get_project_finishing(project_id: str) -> dict[str, Any]:
    try:
        raw = _finishing_path(project_id).read_text(encoding="utf-8")
    except (OSError, ValueError):
        raw = None
    return parse_finishing_settings(raw)


def save_project_finishing(project_id: str, data: Any) -> dict[str, Any]:
    settings = validate_finishing_settings(data)
    path = _finishing_path(project_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    # Written whole under another name, so a crash never leaves half a file.
    fd, tmp = tempfile.mkstemp(prefix=".finishing_", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(settings, handle)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return settings
