"""Official plugin registry for Studio 2.0.

The registry is the versioned JSON file ``official_registry.json`` next to this
module. "Official" means two things, both checked when the file is read: the
repository is one this project owns, and the entry pins an exact commit, so an
install can never follow a moving branch. An entry that breaks either rule makes
the whole file invalid, with the entry named in the error.

Nothing is read at import time; each public function reads the file when called.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from app.engines.engine_ids import PLUGIN_FOLDER_RE

logger = logging.getLogger(__name__)

REGISTRY_PATH = Path(__file__).with_name("official_registry.json")
REGISTRY_VERSION = "1.0"

# GitHub accounts whose repositories may carry the "official" label.
OWNED_GITHUB_OWNERS = frozenset({"senigami"})

_ID_RE = PLUGIN_FOLDER_RE
_COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
_REPO_PATH_RE = re.compile(r"^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$")

_REQUIRED_TEXT = ("id", "name", "summary", "trust_level", "repo_url", "commit", "version")
_OPTIONAL_TEXT = ("homepage", "docs_url", "icon", "min_studio")
_OPTIONAL_TEXT_LISTS = ("tags", "compatibility", "requirements")


class RegistryError(ValueError):
    """The registry file is missing, unreadable, or breaks a rule above."""


def _repo_identity(url: str) -> tuple[str, str] | None:
    """Return the lower-cased (owner, repo) of an https GitHub URL, or None for any other shape."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or parsed.netloc.lower() != "github.com":
        return None
    if parsed.username or parsed.password or parsed.params or parsed.query or parsed.fragment:
        return None
    match = _REPO_PATH_RE.fullmatch(parsed.path)
    if not match:
        return None
    return match.group(1).lower(), match.group(2).lower()


def _check_entry(entry: Any, index: int, seen_ids: set[str]) -> None:
    label = f"entry {index}"
    if not isinstance(entry, dict):
        raise RegistryError(f"{label}: must be an object")
    entry_id = entry.get("id")
    if isinstance(entry_id, str) and entry_id:
        label = f"entry {index} ({entry_id})"

    def fail(field: str, reason: str) -> RegistryError:
        return RegistryError(f"{label}: {field}: {reason}")

    for field in _REQUIRED_TEXT:
        if field not in entry:
            raise fail(field, "is required")
        if not isinstance(entry[field], str) or not entry[field].strip():
            raise fail(field, "must be a non-empty string")
    for field in _OPTIONAL_TEXT:
        if field in entry and not isinstance(entry[field], str):
            raise fail(field, "must be a string")
    for field in _OPTIONAL_TEXT_LISTS:
        value = entry.get(field)
        if field in entry and (not isinstance(value, list) or not all(isinstance(v, str) for v in value)):
            raise fail(field, "must be a list of strings")

    if not _ID_RE.fullmatch(entry["id"]):
        raise fail("id", "must look like tts_<name> (lower-case letters and digits)")
    if entry["id"] in seen_ids:
        raise fail("id", "duplicate id")
    if entry["trust_level"] != "official":
        raise fail("trust_level", 'must be "official"; community repos are never listed')
    if not _VERSION_RE.fullmatch(entry["version"]):
        raise fail("version", "must be MAJOR.MINOR.PATCH")
    if not _COMMIT_RE.fullmatch(entry["commit"]):
        raise fail("commit", "must be a full 40-character lower-case commit SHA, not a branch or tag")
    identity = _repo_identity(entry["repo_url"])
    if identity is None:
        raise fail("repo_url", "must be an https://github.com/<owner>/<repo> URL with no credentials or query")
    if identity[0] not in OWNED_GITHUB_OWNERS:
        raise fail("repo_url", f"only repositories owned by {', '.join(sorted(OWNED_GITHUB_OWNERS))} can be official")
    seen_ids.add(entry["id"])


def load_registry(path: Path | None = None) -> list[dict[str, Any]]:
    """Read and validate the registry file, returning its plugin entries.

    Raises ``RegistryError`` naming the file and the offending entry.
    """
    path = Path(path) if path is not None else REGISTRY_PATH
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise RegistryError(f"{path.name}: registry file not found") from exc
    except (OSError, ValueError) as exc:
        raise RegistryError(f"{path.name}: cannot read registry file ({type(exc).__name__})") from exc

    try:
        if not isinstance(document, dict):
            raise RegistryError("the document must be a JSON object")
        if document.get("registry_version") != REGISTRY_VERSION:
            raise RegistryError(
                f"registry_version must be {REGISTRY_VERSION!r}, found {document.get('registry_version')!r}"
            )
        plugins = document.get("plugins")
        if not isinstance(plugins, list):
            raise RegistryError("plugins must be a list")
        seen_ids: set[str] = set()
        for index, entry in enumerate(plugins):
            _check_entry(entry, index, seen_ids)
    except RegistryError as exc:
        raise RegistryError(f"{path.name}: {exc}") from None
    return plugins


def get_official_registry() -> list[dict[str, Any]]:
    """Return the official plugins: only entries with an owned, commit-pinned repo."""
    return load_registry()


def pinned_commit_for(git_url: str, path: Path | None = None) -> str | None:
    """Return the pinned commit when ``git_url`` is an official repo, else None.

    A registry that cannot be read pins nothing: the install then follows the
    community path (consent dialog, no official label), as for any pasted URL.
    """
    identity = _repo_identity(git_url or "")
    if identity is None:
        return None
    try:
        entries = load_registry(path)
    except RegistryError:
        logger.warning("Official registry unreadable; treating %s as a community install", git_url, exc_info=True)
        return None
    for entry in entries:
        if _repo_identity(entry["repo_url"]) == identity:
            return entry["commit"]
    return None
