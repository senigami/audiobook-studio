"""Per-book audio finishing and export settings.

Stored as versioned JSON in ``projects.finishing_settings``; a book that has
none assembles exactly as it always did.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from app.engines.export_presets import (
    CUSTOM_PRESET,
    DEFAULT_EXPORT_PRESET,
    resolve_export_preset,
    validate_custom_preset,
)

logger = logging.getLogger(__name__)

FINISHING_SETTINGS_VERSION = 1


def default_finishing_settings() -> dict[str, Any]:
    return {
        "version": FINISHING_SETTINGS_VERSION,
        "export_preset": DEFAULT_EXPORT_PRESET,
        "custom": None,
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
    return settings


def parse_finishing_settings(raw: str | None) -> dict[str, Any]:
    """Settings stored on a project row; defaults when absent, unreadable or from another version."""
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


def get_project_finishing(project: dict[str, Any]) -> dict[str, Any]:
    return parse_finishing_settings(project.get("finishing_settings"))


def save_project_finishing(project_id: str, data: Any) -> dict[str, Any]:
    from app.db.projects import update_project  # noqa: PLC0415

    settings = validate_finishing_settings(data)
    update_project(project_id, finishing_settings=json.dumps(settings))
    return settings
