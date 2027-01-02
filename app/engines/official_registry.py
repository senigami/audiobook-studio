"""Official plugin registry for Studio 2.0.

The registry is the versioned JSON file ``official_registry.json`` next to this
module. "Official" means two things, both checked when the file is read: the
repository is one this project owns, and the entry pins an exact commit, so an
install can never follow a moving branch. An entry that breaks either rule makes
the whole file invalid, with the entry named in the error.

An entry may also name a ``logo``: a file in ``registry_logos/`` beside this
module. A logo that fails its checks is dropped and the entry stays.

An entry may list the ``platforms`` it works on (``PLATFORMS``); without the
field it works on all of them. ``entries_for_this_system`` keeps the entries the
computer running Studio can use.

Nothing is read at import time; each public function reads the file when called.
"""

from __future__ import annotations

import json
import logging
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from app.engines.engine_ids import PLUGIN_FOLDER_RE
from app.utils.pathing import secure_join_flat

logger = logging.getLogger(__name__)

REGISTRY_PATH = Path(__file__).with_name("official_registry.json")
REGISTRY_VERSION = "1.0"

# Vendor marks shipped with Studio, named by an entry's optional ``logo``.
LOGO_DIR = Path(__file__).with_name("registry_logos")
LOGO_MEDIA_TYPES = {".svg": "image/svg+xml", ".png": "image/png"}
LOGO_MAX_BYTES = 64 * 1024
_LOGO_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*\.(?:svg|png)$")

# GitHub accounts whose repositories may carry the "official" label.
OWNED_GITHUB_OWNERS = frozenset({"senigami"})

_ID_RE = PLUGIN_FOLDER_RE
_COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
_REPO_PATH_RE = re.compile(r"^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$")

_REQUIRED_TEXT = ("id", "name", "summary", "trust_level", "repo_url", "commit", "version")
_OPTIONAL_TEXT = ("homepage", "docs_url", "icon", "min_studio", "whats_new")
_OPTIONAL_TEXT_LISTS = ("tags", "compatibility", "requirements")

# The systems an entry's optional ``platforms`` may name, keyed by ``sys.platform`` prefix.
_SYS_PLATFORM_NAMES = {"darwin": "macos", "win32": "windows", "linux": "linux"}
PLATFORMS = frozenset(_SYS_PLATFORM_NAMES.values())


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

    if "platforms" in entry:
        platforms = entry["platforms"]
        if not isinstance(platforms, list) or not platforms:
            raise fail("platforms", "must be a non-empty list; leave the field out for all systems")
        if not all(isinstance(p, str) and p in PLATFORMS for p in platforms):
            raise fail("platforms", f"may only name {', '.join(sorted(PLATFORMS))}")
        if len(set(platforms)) != len(platforms):
            raise fail("platforms", "names a system twice")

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


def registry_logo_file(value: Any) -> Path | None:
    """The shipped image an entry's ``logo`` names, or None when it names none that is safe to serve.

    The value must be a plain lower-case file name ending in .svg or .png, the
    file must sit in ``LOGO_DIR`` itself and be no larger than ``LOGO_MAX_BYTES``.
    """
    if not isinstance(value, str):
        return None
    try:
        path = secure_join_flat(LOGO_DIR, value)
    except ValueError:
        return None
    if not _LOGO_NAME_RE.fullmatch(value):
        return None
    try:
        if not path.is_file() or path.stat().st_size > LOGO_MAX_BYTES:
            return None
    except OSError:
        return None
    return path


def _drop_bad_logo(entry: dict[str, Any]) -> None:
    """Remove a ``logo`` that fails its checks, so the entry is listed with its letter tile."""
    if "logo" in entry and registry_logo_file(entry["logo"]) is None:
        logger.warning("Official registry: ignoring the logo of %s (%r)", entry["id"], entry["logo"])
        del entry["logo"]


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
        return validate_registry_document(document)
    except RegistryError as exc:
        raise RegistryError(f"{path.name}: {exc}") from None


def validate_registry_document(document: Any) -> list[dict[str, Any]]:
    """Check a parsed registry document, from the shipped file or a downloaded copy, and return its entries."""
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
        _drop_bad_logo(entry)
    return plugins


def version_tuple(value: Any) -> tuple[int, int, int] | None:
    """``MAJOR.MINOR.PATCH`` as a comparable tuple, or None for any other text."""
    if not isinstance(value, str) or not _VERSION_RE.fullmatch(value.strip()):
        return None
    major, minor, patch = (int(part) for part in value.strip().split("."))
    return major, minor, patch


def _runs_on_this_studio(entry: dict[str, Any]) -> bool:
    from app.version import STUDIO_VERSION  # noqa: PLC0415

    needed = entry.get("min_studio")
    if not needed:
        return True
    needed_version, running = version_tuple(needed), version_tuple(STUDIO_VERSION)
    return needed_version is not None and running is not None and needed_version <= running


def merge_newer_entries(shipped: list[dict[str, Any]], newer: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The shipped list with each entry replaced by a newer reviewed version, plus reviewed engines it lacks.

    An entry from ``newer`` is used only when this Studio can run it
    (``min_studio``) and its version is above the shipped one, so a Studio
    update is never held back by an older downloaded list.
    """
    usable = {e["id"]: e for e in newer if _runs_on_this_studio(e)}
    merged = []
    for entry in shipped:
        candidate = usable.pop(entry["id"], None)
        ahead = candidate is not None and (version_tuple(candidate["version"]) or (0, 0, 0)) > (
            version_tuple(entry["version"]) or (0, 0, 0)
        )
        merged.append(candidate if ahead else entry)
    return merged + list(usable.values())


def get_official_registry() -> list[dict[str, Any]]:
    """Return the official plugins: only entries with an owned, commit-pinned repo.

    The shipped file, brought forward by the last downloaded copy of the same
    reviewed list (``plugin_updates``), which is checked by the same rules.
    """
    shipped = load_registry()
    from app.engines.plugin_updates import downloaded_entries  # noqa: PLC0415

    return merge_newer_entries(shipped, downloaded_entries())


def entries_for_this_system(entries: list[dict[str, Any]], sys_platform: str | None = None) -> list[dict[str, Any]]:
    """The entries that can work on the computer running Studio.

    Judged on the server, which is what runs an engine, never on the browser.
    An unknown system keeps only entries that name no platforms.
    """
    current = sys_platform if sys_platform is not None else sys.platform
    name = next((n for prefix, n in _SYS_PLATFORM_NAMES.items() if current.startswith(prefix)), None)
    return [e for e in entries if "platforms" not in e or name in e["platforms"]]


def pinned_commit_for(git_url: str, path: Path | None = None) -> str | None:
    """Return the pinned commit when ``git_url`` is an official repo, else None.

    A registry that cannot be read pins nothing: the install then follows the
    community path (consent dialog, no official label), as for any pasted URL.
    """
    identity = _repo_identity(git_url or "")
    if identity is None:
        return None
    try:
        entries = load_registry(path) if path is not None else get_official_registry()
    except RegistryError:
        logger.warning("Official registry unreadable; treating %s as a community install", git_url, exc_info=True)
        return None
    for entry in entries:
        if _repo_identity(entry["repo_url"]) == identity:
            return entry["commit"]
    return None
