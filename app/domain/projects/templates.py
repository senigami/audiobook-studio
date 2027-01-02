"""Book templates: a book's chapter list, cast and settings, kept for the next book in a series.

Each template is one versioned JSON file in the templates folder. A template
never holds chapter text or audio.
"""

from __future__ import annotations

import json
import logging
import os
import re
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any

from app.utils.pathing import secure_join_flat

logger = logging.getLogger(__name__)

TEMPLATE_VERSION = 1
MAX_TEMPLATE_NAME = 120
_TEMPLATE_ID_RE = re.compile(r"^[0-9a-f]{32}$")
_CAST_FIELDS = (
    "name", "display_name", "speaker_profile_name", "default_emotion", "color",
    "role", "character_type", "aliases", "voice_guidance",
)


class TemplateError(ValueError):
    """A template request that cannot be honoured; the message is safe to show."""


def _templates_dir() -> Path:
    from app.core import config  # noqa: PLC0415

    return Path(config.TEMPLATES_DIR)


def _template_path(template_id: str) -> Path:
    if not isinstance(template_id, str) or not _TEMPLATE_ID_RE.fullmatch(template_id):
        raise TemplateError("Invalid template id")
    return secure_join_flat(_templates_dir(), f"{template_id}.json")


def _clean_name(name: Any) -> str:
    cleaned = " ".join(str(name or "").split())
    if not cleaned:
        raise TemplateError("A template needs a name")
    if len(cleaned) > MAX_TEMPLATE_NAME:
        raise TemplateError(f"A template name can be at most {MAX_TEMPLATE_NAME} characters")
    return cleaned


def _text(value: Any) -> str | None:
    return value if isinstance(value, str) and value else None


def validate_template(data: Any) -> dict[str, Any]:
    """Return a clean template built from ``data``; TemplateError when it is not one this version reads."""
    if not isinstance(data, dict) or data.get("template_version") != TEMPLATE_VERSION:
        raise TemplateError("Unsupported template version")
    template_id = data.get("id")
    if not isinstance(template_id, str) or not _TEMPLATE_ID_RE.fullmatch(template_id):
        raise TemplateError("Invalid template id")
    settings = data.get("settings") if isinstance(data.get("settings"), dict) else {}
    chapters = [
        {"title": str(chapter["title"])}
        for chapter in data.get("chapters") or []
        if isinstance(chapter, dict) and str(chapter.get("title") or "").strip()
    ]
    cast = [
        {field: member.get(field) if isinstance(member.get(field), str) else None for field in _CAST_FIELDS}
        for member in data.get("cast") or []
        if isinstance(member, dict) and isinstance(member.get("name"), str) and member["name"].strip()
    ]
    created_at = data.get("created_at") or 0.0
    if isinstance(created_at, bool) or not isinstance(created_at, (int, float)):
        raise TemplateError("Invalid template date")
    return {
        "template_version": TEMPLATE_VERSION,
        "id": template_id,
        "name": _clean_name(data.get("name")),
        "created_at": float(created_at),
        "settings": {
            "series": _text(settings.get("series")),
            "author": _text(settings.get("author")),
            "speaker_profile_name": _text(settings.get("speaker_profile_name")),
            "finishing": settings.get("finishing") if isinstance(settings.get("finishing"), dict) else None,
        },
        "chapters": chapters,
        "cast": cast,
    }


def _summary(template: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": template["id"],
        "name": template["name"],
        "created_at": template["created_at"],
        "series": template["settings"]["series"],
        "author": template["settings"]["author"],
        "chapter_count": len(template["chapters"]),
        "cast_count": len(template["cast"]),
    }


def _read(path: Path) -> dict[str, Any]:
    template = validate_template(json.loads(path.read_text(encoding="utf-8")))
    if f"{template['id']}.json" != path.name:
        raise TemplateError("Template id does not match its file")
    return template


def list_templates() -> list[dict[str, Any]]:
    root = _templates_dir()
    if not root.is_dir():
        return []
    found = []
    for entry in root.iterdir():
        if entry.suffix != ".json" or not entry.is_file():
            continue
        try:
            found.append(_summary(_read(entry)))
        except (OSError, ValueError):
            logger.warning("Skipping unreadable book template %s", entry.name)
    return sorted(found, key=lambda item: (item["name"].lower(), item["created_at"]))


def get_template(template_id: str) -> dict[str, Any] | None:
    path = _template_path(template_id)
    if not path.is_file():
        return None
    try:
        return _read(path)
    except (OSError, ValueError):
        logger.warning("Book template %s is unreadable", path.name)
        return None


def save_template_from_project(project_id: str, name: Any) -> dict[str, Any]:
    from app.db.chapters import list_chapters  # noqa: PLC0415
    from app.db.characters import get_characters  # noqa: PLC0415
    from app.db.projects import get_project  # noqa: PLC0415
    from app.domain.projects.finishing import get_project_finishing  # noqa: PLC0415

    project = get_project(project_id)
    if not project:
        raise LookupError("Project not found")
    template = validate_template({
        "template_version": TEMPLATE_VERSION,
        "id": uuid.uuid4().hex,
        "name": name,
        "created_at": time.time(),
        "settings": {
            "series": project.get("series"),
            "author": project.get("author"),
            "speaker_profile_name": project.get("speaker_profile_name"),
            "finishing": get_project_finishing(project_id),
        },
        # Titles only: the text and audio stay with the book they came from.
        "chapters": [{"title": chapter.get("title")} for chapter in list_chapters(project_id)],
        "cast": [member for member in get_characters(project_id) if not member.get("chapter_id")],
    })
    path = _template_path(template["id"])
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".template_", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(template, handle)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return _summary(template)


def delete_template(template_id: str) -> bool:
    path = _template_path(template_id)
    if not path.is_file():
        return False
    path.unlink()
    return True


def create_project_from_template(
    template_id: str,
    name: Any,
    *,
    series: str | None = None,
    author: str | None = None,
    series_position: int | None = None,
) -> str:
    from app.db.chapters import create_chapter  # noqa: PLC0415
    from app.db.characters import create_character, update_character  # noqa: PLC0415
    from app.db.projects import create_project  # noqa: PLC0415
    from app.domain.projects.finishing import save_project_finishing  # noqa: PLC0415

    template = get_template(template_id)
    if template is None:
        raise LookupError("Template not found")
    book_name = " ".join(str(name or "").split())
    if not book_name:
        raise TemplateError("A book needs a title")
    settings = template["settings"]
    project_id = create_project(
        book_name,
        (series or "").strip() or settings["series"],
        (author or "").strip() or settings["author"],
        None,
        settings["speaker_profile_name"],
        series_position=series_position,
    )
    for order, chapter in enumerate(template["chapters"]):
        create_chapter(project_id, chapter["title"], None, sort_order=order)
    for member in template["cast"]:
        extras = {
            field: member[field]
            for field in ("display_name", "role", "character_type", "aliases", "voice_guidance")
            if member.get(field) is not None
        }
        character_id = create_character(
            project_id,
            member["name"],
            member.get("speaker_profile_name"),
            member.get("default_emotion") or "Neutral",
            **({"color": member["color"]} if member.get("color") else {}),
        )
        if extras:
            update_character(character_id, **extras)
    if settings["finishing"]:
        try:
            save_project_finishing(project_id, settings["finishing"])
        except ValueError:
            logger.warning("Template %s holds export settings this version cannot use; the new book keeps the defaults", template_id)
    return project_id
