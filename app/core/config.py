from __future__ import annotations
import os
import re
import uuid
import logging
from pathlib import Path
from typing import Optional, Union

from ..utils.pathing import safe_join, safe_join_flat, find_secure_file, secure_join_flat

BASE_DIR = Path(os.getenv("AUDIOBOOK_BASE_DIR", str(Path(__file__).resolve().parents[2])))


def _read_data_dir() -> Optional[Path]:
    """The user's library folder from AUDIOBOOK_STUDIO_DATA_DIR, or None when unset.

    A launcher (Pinokio) sets it to keep the library outside the app checkout, so
    deleting the checkout cannot delete projects, voices, settings or databases.
    An empty value counts as unset. A relative value is made absolute against the
    working directory at load time, so a later chdir cannot move the library.
    """
    raw = os.getenv("AUDIOBOOK_STUDIO_DATA_DIR", "").strip()
    if not raw:
        return None
    return Path(os.path.abspath(os.path.expanduser(raw)))


# Set: parent of every user-data folder, state.json and both databases (each
# folder's own variable still wins). Unset: the historical layout, unchanged.
DATA_DIR: Optional[Path] = _read_data_dir()
USER_DATA_ROOT = DATA_DIR if DATA_DIR is not None else BASE_DIR


def default_db_path(filename: str) -> Path:
    """Default location of a database file when its own variable is unset.

    With AUDIOBOOK_STUDIO_DATA_DIR unset this stays the bare filename, which
    SQLite resolves against the working directory (the historical behaviour).
    """
    return DATA_DIR / filename if DATA_DIR is not None else Path(filename)

# Global limits
PART_CHAR_LIMIT = 30000
MAKE_MP3_DEFAULT = False
MP3_QUALITY = "2"  # ffmpeg -q:a 2
AUDIOBOOK_BITRATE = "64k"

REPORT_DIR = Path(os.getenv("REPORT_DIR", str(USER_DATA_ROOT / "reports")))
VOICES_DIR = Path(os.getenv("VOICES_DIR", str(USER_DATA_ROOT / "voices")))
PROJECTS_DIR = Path(os.getenv("PROJECTS_DIR", str(USER_DATA_ROOT / "projects")))
TEMPLATES_DIR = Path(os.getenv("TEMPLATES_DIR", str(USER_DATA_ROOT / "templates")))
# v1 stored shared covers here. Only the v1 to v2 cover migration reads it; nothing writes to it.
LEGACY_COVER_DIR = Path(os.getenv("LEGACY_COVER_DIR", str(USER_DATA_ROOT / "uploads" / "covers")))
TRANSIENT_DIR = Path(os.getenv("TRANSIENT_DIR", str(USER_DATA_ROOT / "transient")))
TRASH_DIR = Path(os.getenv("TRASH_DIR", str(USER_DATA_ROOT / "trash")))
LOG_DIR = Path(os.getenv("LOG_DIR", str(USER_DATA_ROOT / "logs")))

# Storage layout constants
PLUGINS_DIR = Path(os.getenv("PLUGINS_DIR", str(BASE_DIR / "tts_engines")))
PLUGIN_DATA_DIR = Path(os.getenv("PLUGIN_DATA_DIR", str(USER_DATA_ROOT / "plugin_data")))
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
SAFE_PROJECT_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
SAFE_VOICE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._ -]*$")


def canonical_voice_name(name: str) -> str:
    if not name or not isinstance(name, str):
        raise ValueError("Invalid voice name")
    clean = name.strip()
    if not SAFE_VOICE_NAME_RE.fullmatch(clean):
        raise ValueError(f"Invalid voice name: {name}")
    return clean


def _canonical_project_id(project_id: str) -> str:
    try:
        return str(uuid.UUID(project_id))
    except (ValueError, TypeError, AttributeError):
        raise ValueError(f"Invalid project id: {project_id}")


def get_project_dir(project_id: str) -> Path:
    from app.storage.manager import get_storage_manager
    return get_storage_manager().get_project_context(project_id).root


def get_project_m4b_dir(project_id: str) -> Path:
    from app.storage.manager import get_storage_manager
    return get_storage_manager().get_project_context(project_id).m4b_dir


def get_project_cover_dir(project_id: str) -> Path:
    from app.storage.manager import get_storage_manager
    return get_storage_manager().get_project_context(project_id).cover_dir


def get_project_trash_dir(project_id: str) -> Path:
    from app.storage.manager import get_storage_manager
    return get_storage_manager().get_project_context(project_id).trash_dir


def canonical_chapter_id(chapter_id: str) -> str:
    try:
        return str(uuid.UUID(chapter_id))
    except (ValueError, TypeError, AttributeError):
        # We only accept UUIDs for chapter IDs in version 2 storage
        raise ValueError(f"Invalid chapter id: {chapter_id}")


def get_chapter_dir(project_id: str, chapter_id: str) -> Path:
    from app.storage.manager import get_storage_manager
    return get_storage_manager().get_project_context(project_id).get_chapter_dir(chapter_id)


def get_voice_dir(voice_name: str) -> Path:
    """Returns the root directory for a voice."""
    from app.storage.manager import get_storage_manager
    return get_storage_manager().get_voice_dir(voice_name)


def get_variant_dir(voice_name: str, variant_name: str) -> Path:
    """Returns the directory for a voice variant in nested layout."""
    return safe_join(get_voice_dir(voice_name), variant_name)


def is_safe(path: Union[Path, str]) -> bool:
    """Rule 9: Validates that a path is within trusted application roots."""
    from app.storage.manager import get_storage_manager
    return get_storage_manager().is_safe(path)


def _find_file(directory: Path, filename: str) -> Optional[Path]:
    """Rule 8: Enumerate trusted root and match by entry.name for existing files."""
    from app.storage.manager import get_storage_manager
    return get_storage_manager()._find_file(directory, filename)


def resolve_chapter_asset_path(
    project_id: Optional[str],
    chapter_id: str,
    asset_type: str,
    filename: Optional[str] = None,
) -> Optional[Path]:
    """Resolves a chapter asset path by checking the V2 nested layout only.

    Supported asset_types: 'text', 'audio', 'segment'
    """
    from app.storage.manager import get_storage_manager
    return get_storage_manager().resolve_chapter_asset_path(
        project_id, chapter_id, asset_type, filename=filename
    )
