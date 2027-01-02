"""Plugin import/staging pipeline for the TTS Server.

Handles installing new engine plugins from an uploaded .zip or a GitHub
repository: path-containment checks on zip extraction, symlink rejection on
cloned repos, and the two-phase preview/confirm staging flow (a plugin is
staged under ``.preview_<token>`` and only moved to its final
``tts_<engine_id>`` directory once the caller POSTs
``/plugins/confirm/<token>``).

Route decorators stay in ``app.tts_server.server`` (the sole HTTP/FastAPI
boundary per that module's docstring) — this module holds the underlying
logic, called from thin wrappers there. Functions here take the caller's
current ``plugins_dir`` explicitly rather than importing ``server``'s mutable
global at module scope, and reach back into ``server`` only via a lazy,
function-local import (matching this module's existing lazy-import
convention) to avoid a server<->plugin_staging import cycle.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import stat
import sys
import threading
import uuid
from pathlib import Path, PureWindowsPath
from typing import Any

from fastapi import HTTPException

from app.utils.pathing import safe_join, secure_join_flat
from app.engines.engine_ids import PLUGIN_FOLDER_RE, is_built_in, is_valid_engine_id

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Plugin staging store — keyed by opaque UUID token
# ---------------------------------------------------------------------------

_staging_lock = threading.Lock()
# token -> {"staging_dir": Path, "engine_id": str, "display_name": str,
#           "version": str|None, "requirements": list[str]}
_staging: dict[str, dict] = {}


# Where the replaced install waits while its update loads. Startup settles any left behind.
UPDATE_BACKUP_PREFIX = ".update_backup_"
# Inside a newly swapped-in folder until it has loaded once.
UPDATE_UNVERIFIED_MARKER = ".studio_unverified"
_update_lock = threading.Lock()

UPDATE_BUSY_DETAIL = "A render is in progress. Update when it has finished."
UPDATE_FAILED_DETAIL = "The update failed, so the version you had was put back."
UPDATE_NOT_RESTORED_DETAIL = (
    "The update failed and the version you had could not be put back. Restart Studio; "
    "if the engine is still missing, add it again. Your settings and keys are kept."
)
UPDATE_NEEDS_PACKAGES_DETAIL = (
    "This update needs new packages, so it can't be installed from here. "
    "Uninstall the engine and add it again to review them. Your settings and keys are kept."
)

_GITHUB_REPO_RE = re.compile(r"^/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?/?$")


# ---------------------------------------------------------------------------
# Size ceilings (issue #219a) — an uploaded plugin .zip is untrusted input from
# the moment it hits /plugins/import or /plugins/preview: an unbounded read()
# followed by extractall() is a memory/disk exhaustion (zip-bomb) vector that
# runs before any manifest validation. Chosen generously above any real
# plugin's footprint so legitimate installs never hit them, tight enough to
# bound the blast radius of a malicious one.
# ---------------------------------------------------------------------------

# A plugin bundle is source + a manifest + maybe a few small fixture/sample
# assets — 200 MB comfortably covers that with headroom while still capping
# how much an attacker can push through the upload boundary in one request.
MAX_PLUGIN_UPLOAD_BYTES = 200 * 1024 * 1024  # 200 MB

# The classic zip-bomb defence: bound the SUM of declared uncompressed sizes
# across all members before extractall() touches disk, not just the
# compressed upload size. Python's zipfile trusts (and enforces) this
# central-directory `file_size` field when reading/extracting a member, so
# checking it up front is a real bound on extraction output, not just a
# heuristic. 2 GB is far beyond any real plugin's unpacked size.
MAX_PLUGIN_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB

# A second, independent zip-bomb shape: many tiny/empty members instead of one
# huge one (inode/extraction-call exhaustion). No real plugin needs anywhere
# near this many files.
MAX_PLUGIN_ZIP_MEMBERS = 10_000

# Any single config file this module reads directly (manifest.json,
# settings_schema.json, requirements.txt) before extraction even starts.
# These are always small in a real plugin; 10 MB is generous headroom.
MAX_PLUGIN_CONFIG_FILE_BYTES = 10 * 1024 * 1024  # 10 MB



def delete_tree(folder: Path, *, ignore_errors: bool = False) -> None:
    """``rmtree`` that clears a read-only flag and retries.

    Windows refuses to delete a read-only file, which git's object files are.
    Only entries inside ``folder`` have their mode changed, never through a link.
    With ``ignore_errors`` what cannot be deleted is left and the rest still goes.
    """

    def retry(func, failed, exc) -> None:
        try:
            if func not in (os.unlink, os.rmdir):
                raise exc
            failed = Path(failed)
            for entry in (failed.parent, failed):
                if (entry == folder or folder in entry.parents) and not entry.is_symlink():
                    os.chmod(entry, stat.S_IMODE(entry.lstat().st_mode) | stat.S_IWRITE)
            func(failed)
        except OSError:
            if not ignore_errors:
                raise

    if sys.version_info >= (3, 12):
        shutil.rmtree(folder, onexc=retry)
    else:
        shutil.rmtree(folder, onerror=lambda func, failed, info: retry(func, failed, info[1]))


def _discard_folder(plugins_dir: Path, folder: Path) -> None:
    """Move ``folder`` to a scratch name, then delete it. Never raises.

    The scratch name is never loaded and startup sweeps it, so what cannot be
    deleted now is out of the way of the next update.
    """
    # The staging prefix: swept at startup.
    aside = plugins_dir / f".preview_{uuid.uuid4().hex}"
    try:
        folder.rename(aside)
    except OSError as exc:
        logger.warning("Could not move %s aside: %s", folder.name, exc)
        aside = folder
    delete_tree(aside, ignore_errors=True)
    if aside.exists():
        logger.warning("Could not delete %s; startup will try again", aside.name)


def discard_update_backup(plugins_dir: Path, folder: str) -> None:
    """Delete the old version an update left behind, so startup cannot put it back."""
    backup = plugins_dir / f"{UPDATE_BACKUP_PREFIX}{folder}"
    if backup.is_dir() and not backup.is_symlink():
        _discard_folder(plugins_dir, backup)


def clear_leftover_folder(plugins_dir: Path, target_dir: Path) -> None:
    """Remove ``target_dir`` when it is only leftovers (no ``manifest.json``); 409 when it is a real install.

    An upgrade that deletes tracked engine files can leave ``__pycache__`` or other
    untracked files behind, which would otherwise read as "already installed".
    Symlinks and folders outside ``plugins_dir`` are never touched.
    """
    conflict = HTTPException(status_code=409, detail="A plugin with this engine_id is already installed.")
    if target_dir.is_symlink():
        raise conflict
    if not target_dir.exists():
        return
    if not target_dir.is_dir() or (target_dir / "manifest.json").exists():
        raise conflict
    if target_dir.resolve().parent != plugins_dir.resolve():
        raise conflict
    logger.info("Removing leftover folder with no manifest: %s", target_dir)
    delete_tree(target_dir)


def _reject_oversized_zip(zf) -> list:
    """Cheap, early member-count and declared-size pre-filter.

    ``member.file_size`` is read from the archive's own central directory --
    ordinary attacker-controlled metadata. Bounding it here is a real,
    correct check for an HONESTLY-declared huge archive (the ordinary case),
    but is not by itself proof against a member that LIES about its declared
    size while decompressing to something larger.

    That lie turns out to matter only for a specific pair of call sites, not
    everywhere ``zipfile`` touches a member's bytes -- confirmed empirically
    rather than assumed. ``zipfile.ZipFile.read(name)`` (and, transitively,
    ``extractall()``, which streams through the same bounded ``.open()`` path
    per member) both cap a member's decompressed OUTPUT at its declared
    ``file_size`` before validating CRC, so a forged-small declaration
    against a real-large payload is caught almost instantly with negligible
    memory cost through those APIs. The one call this module used to make
    that is NOT bounded that way is the single-shot convenience read,
    ``ZipFile.read(name)`` -- it decompresses a member's entire DEFLATE
    stream in one call regardless of declared size, deferring the size/CRC
    check to the very end. Measured directly: an 800 MB payload declared as
    100 bytes fully decompressed (RSS +839 MB) before ``zf.read()`` raised
    ``BadZipFile`` on the resulting CRC mismatch; the same forged member read
    through ``zf.open(member)`` in a chunked loop raised the identical
    ``BadZipFile`` after 0 bytes and negligible memory, because the streaming
    reader's own EOF tracking stopped it at the declared size first.

    So: this sum is a fast, honest-case pre-filter, not the sole line of
    defence. ``_safe_read_member`` below replaces the vulnerable
    ``zf.read(name)`` calls (manifest.json / settings_schema.json /
    requirements.txt, all read before extraction starts) with the same
    bounded streaming pattern ``extractall()`` already used safely.
    ``_safe_extractall`` does the same for the extraction step itself --
    not because ``extractall()`` was proven exploitable, but so the
    ceiling is an explicit, tested property of this module rather than an
    implicit side effect of ``zipfile``'s internal ``_left`` bookkeeping,
    and so a corrupted/tampered member is reported as a clean rejection
    instead of an opaque 500.

    ``zf`` is a ``zipfile.ZipFile`` -- left untyped since ``zipfile`` is only
    ever imported lazily inside this module's caller functions.

    Returns ``zf.infolist()`` so callers don't need a second pass. Raises
    HTTPException(413) — a client payload-too-large condition, not a 500 —
    without extracting anything.
    """
    members = zf.infolist()
    if len(members) > MAX_PLUGIN_ZIP_MEMBERS:
        raise HTTPException(status_code=413, detail="Plugin zip contains too many files.")
    total_uncompressed = sum(m.file_size for m in members)
    if total_uncompressed > MAX_PLUGIN_UNCOMPRESSED_BYTES:
        raise HTTPException(status_code=413, detail="Plugin zip is too large when uncompressed.")
    return members


_STREAM_CHUNK_BYTES = 1024 * 1024  # 1 MB read/decompress granularity


def _safe_read_member(zf, member, *, max_bytes: int, what: str) -> bytes:
    """Read one member's DECOMPRESSED content, bounded by real bytes produced.

    Reads through ``zf.open(member)`` in fixed-size chunks rather than the
    vulnerable ``zf.read(name)`` (see ``_reject_oversized_zip`` above for why
    that call specifically, and not ``extractall()``, was the real gap).
    Also translates ``zipfile.BadZipFile`` -- the CRC-mismatch a forged or
    otherwise corrupted member produces -- into a clean 400 rather than
    letting it propagate as a raw 500 or get mis-caught by an unrelated
    ``except Exception`` elsewhere in the caller (e.g. the JSON-parse
    handler, which would report it as an "invalid manifest.json" and hide
    what actually happened).
    """
    import zipfile

    total = 0
    chunks: list[bytes] = []
    try:
        with zf.open(member) as fh:
            while True:
                chunk = fh.read(_STREAM_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Plugin zip's {what} exceeds the allowed decompressed size.",
                    )
                chunks.append(chunk)
    except zipfile.BadZipFile as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Plugin zip's {what} is corrupted or was tampered with.",
        ) from exc
    return b"".join(chunks)


def _validate_member_paths(members: list) -> None:
    for member in members:
        name = member.orig_filename
        relative = name.removesuffix("/") if member.is_dir() else name
        if ("\\" in name or "\0" in name or PureWindowsPath(name).drive
                or any(part in {"", ".", ".."} for part in relative.split("/"))):
            raise HTTPException(status_code=400, detail="Unsafe path in uploaded archive.")


def _safe_extractall(zf, members: list, staging_dir: Path, *, max_total_bytes: int) -> None:
    """Extract every member, bounding the CUMULATIVE real decompressed output.

    Streams each member through ``zf.open()`` with an explicit running-total
    check, so the ceiling is a tested property of this module rather than an
    implicit side effect of relying on ``extractall()``'s internal per-member
    truncation to keep working the same way across Python versions. Also
    translates ``zipfile.BadZipFile`` into a clean 400 (see
    ``_safe_read_member`` above) instead of the generic 500 the caller's
    broad ``except Exception`` would otherwise produce. Caller is
    responsible for removing ``staging_dir`` on failure.
    """
    import zipfile

    total = 0
    try:
        for member in members:
            target = safe_join(staging_dir, member.filename)
            if member.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(member) as src, open(target, "wb") as dst:
                while True:
                    chunk = src.read(_STREAM_CHUNK_BYTES)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_total_bytes:
                        raise HTTPException(
                            status_code=413,
                            detail="Plugin zip exceeded the allowed decompressed size during extraction.",
                        )
                    dst.write(chunk)
    except zipfile.BadZipFile as exc:
        raise HTTPException(
            status_code=400,
            detail="Plugin zip contains a corrupted or tampered file.",
        ) from exc


def _normalize_github_repo_url(raw_url: str) -> str:
    """Return a canonical GitHub repository URL or raise ``HTTPException``."""
    from urllib.parse import urlparse

    parsed = urlparse(raw_url.strip())
    if parsed.scheme != "https" or parsed.netloc.lower() != "github.com":
        raise HTTPException(status_code=400, detail="Only https://github.com/<owner>/<repo> URLs are supported.")
    if parsed.username or parsed.password or parsed.params or parsed.query or parsed.fragment:
        raise HTTPException(status_code=400, detail="GitHub repository URL must not include credentials, query, or fragment.")
    if not _GITHUB_REPO_RE.fullmatch(parsed.path):
        raise HTTPException(status_code=400, detail="GitHub repository URL must be https://github.com/<owner>/<repo>.")
    return f"https://github.com{parsed.path.rstrip('/')}"


def _reject_staging_symlinks(staging_dir: Path) -> None:
    """Reject cloned plugin repos that contain symlinks before trust confirmation."""
    for entry in staging_dir.rglob("*"):
        if entry.is_symlink():
            raise HTTPException(status_code=400, detail="Plugin repository must not contain symlinks.")


def _parse_requirements(req_text: str) -> list[str]:
    """Return non-empty, non-comment requirement lines."""
    lines = []
    for line in req_text.splitlines():
        stripped = line.strip()
        if stripped and not stripped.startswith("#"):
            lines.append(stripped)
    return lines


def _swap_in_backup(plugins_dir: Path, target: Path, backup: Path) -> None:
    """Put ``backup`` at ``target``, then delete whatever was there.

    The bad folder is renamed to a scratch name first. Deleting it in place could be
    killed after its marker went and before its manifest did, and the next start
    would then trust it and delete the good backup.
    """
    # The staging prefix: never loaded, and swept at startup if this delete is cut short.
    discard = plugins_dir / f".preview_{uuid.uuid4().hex}"
    if target.exists() or target.is_symlink():
        target.rename(discard)
    backup.rename(target)
    delete_tree(discard, ignore_errors=True)


def _finish_interrupted_update(plugins_dir: Path, backup: Path) -> None:
    """Settle an update that stopped mid-swap: keep a new install that loaded, else put the old one back."""
    folder = backup.name[len(UPDATE_BACKUP_PREFIX):]
    if not PLUGIN_FOLDER_RE.match(folder):
        return
    target = plugins_dir / folder
    try:
        # Only the link goes; what it points at is not ours to restore or delete.
        if backup.is_symlink():
            backup.unlink()
            return
        if not backup.is_dir():
            return
        if not (backup / "manifest.json").is_file():
            # What a cut-short delete leaves: never put in place.
            _discard_folder(plugins_dir, backup)
            logger.warning("Deleted the incomplete backup of %s", folder)
            return
        if (target / "manifest.json").is_file() and not target.is_symlink():
            if not (target / UPDATE_UNVERIFIED_MARKER).exists():
                _discard_folder(plugins_dir, backup)
                return
            _swap_in_backup(plugins_dir, target, backup)
        else:
            clear_leftover_folder(plugins_dir, target)
            backup.rename(target)
        logger.warning("Put back %s after an update that did not finish", folder)
    except (OSError, HTTPException) as exc:
        logger.warning("Could not settle the interrupted update of %s: %s", folder, exc)


def settle_interrupted_updates(plugins_dir: Path) -> None:
    """Finish or undo any update the last run left mid-swap. Runs before plugins load."""
    try:
        if not plugins_dir.exists():
            return
        for entry in plugins_dir.iterdir():
            if entry.name.startswith(UPDATE_BACKUP_PREFIX):
                _finish_interrupted_update(plugins_dir, entry)
    except OSError as exc:
        logger.warning("Failed to enumerate plugins dir for interrupted updates: %s", exc)


def sweep_orphaned_staging_dirs(plugins_dir: Path) -> None:
    """Reclaim staging directories whose import or preview ended at shutdown."""
    settle_interrupted_updates(plugins_dir)
    try:
        if not plugins_dir.exists():
            return
        for entry in plugins_dir.iterdir():
            is_scratch = entry.name.startswith(".preview_") or re.fullmatch(r"\.import_[a-f0-9]{32}", entry.name)
            if is_scratch and not entry.is_symlink() and entry.is_dir():
                try:
                    delete_tree(entry)
                    logger.info("Swept orphaned plugin staging dir: %s", entry.name)
                except OSError as exc:
                    logger.warning("Failed to sweep staging dir %s: %s", entry, exc)
    except OSError as exc:
        logger.warning("Failed to enumerate plugins dir for staging sweep: %s", exc)


def _validate_zip_manifest(manifest_data: Any, engine_id: str) -> None:
    """Run the loader's manifest checks before anything is extracted."""
    from app.tts_server.plugin_loader import PluginLoadError, _validate_manifest  # noqa: PLC0415

    try:
        _validate_manifest(manifest=manifest_data, folder_name=f"tts_{engine_id}")
    except PluginLoadError as exc:
        logger.warning("Plugin zip manifest validation failed: %s", exc)
        raise HTTPException(status_code=400, detail=f"Plugin manifest failed validation: {exc}") from exc


def import_plugin_zip(*, content: bytes, filename: str | None, plugins_dir: Path) -> dict[str, Any]:
    """Extract and install a plugin .zip directly (no staging/confirm step)."""
    import io
    import json
    import zipfile
    import uuid

    if not filename or not filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Only .zip files are supported.")

    try:
        zf = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="Invalid zip file.") from exc

    with zf:
        # 1. Size ceilings (issue #219a) before anything else touches the
        # archive's contents, then path safety and member list.
        members = _reject_oversized_zip(zf)
        _validate_member_paths(members)

        # 2. Check for manifest.json
        manifest_names = [m.filename for m in members if m.filename.lower() == "manifest.json"]
        if not manifest_names:
            raise HTTPException(status_code=400, detail="Plugin zip is missing manifest.json")

        # Bounded reads happen OUTSIDE the JSON try/except below: HTTPException
        # is an Exception subclass, so a 413 raised by _safe_read_member inside
        # that block would be swallowed and reported as a 400 "invalid" instead.
        manifest_bytes = _safe_read_member(
            zf, zf.getinfo(manifest_names[0]), max_bytes=MAX_PLUGIN_CONFIG_FILE_BYTES, what="manifest.json"
        )
        try:
            manifest_data = json.loads(manifest_bytes.decode("utf-8"))
        except Exception as exc:
            logger.exception("Failed to parse manifest.json in plugin zip")
            raise HTTPException(status_code=400, detail="Invalid manifest.json.") from exc

        # 2b. Check for optional settings_schema.json
        schema_names = [m.filename for m in members if m.filename.lower() == "settings_schema.json"]
        if schema_names:
            schema_bytes = _safe_read_member(
                zf, zf.getinfo(schema_names[0]), max_bytes=MAX_PLUGIN_CONFIG_FILE_BYTES, what="settings_schema.json"
            )
            try:
                schema_data = json.loads(schema_bytes.decode("utf-8"))
                if not isinstance(schema_data, dict):
                    raise ValueError("settings_schema.json must be a dictionary (object) at the root.")
            except Exception as exc:
                logger.exception("Failed to parse settings_schema.json in plugin zip")
                raise HTTPException(status_code=400, detail="Invalid settings_schema.json.") from exc

        # 3. Validate engine_id
        engine_id = manifest_data.get("engine_id")
        if not engine_id:
            raise HTTPException(status_code=400, detail="manifest.json missing engine_id")

        if not is_valid_engine_id(engine_id):
            raise HTTPException(status_code=400, detail="Invalid engine_id in uploaded plugin manifest.")

        _validate_zip_manifest(manifest_data, engine_id)

        # 4. Check for conflicts
        target_folder = f"tts_{engine_id}"
        target_dir = plugins_dir / target_folder
        clear_leftover_folder(plugins_dir, target_dir)

        # 5. Extract to staging
        staging_dir = plugins_dir / f".import_{uuid.uuid4().hex}"
        try:
            staging_dir.mkdir(parents=True)
            _safe_extractall(zf, members, staging_dir, max_total_bytes=MAX_PLUGIN_UNCOMPRESSED_BYTES)

            # 5b. Post-extract containment check — guard against zip implementations
            # that honour backslash separators on Windows or other bypass techniques.
            staging_resolved = staging_dir.resolve()
            for extracted in staging_dir.rglob("*"):
                if not extracted.resolve().is_relative_to(staging_resolved):
                    raise ValueError(f"Extracted path escapes staging dir: {extracted}")

            # 6. Atomic-ish move
            staging_dir.rename(target_dir)
        except HTTPException:
            # A real ceiling raised mid-extraction (issue #219a follow-up):
            # _safe_extractall may have written a partial member to disk
            # before aborting, so clean up the same as any other failure, but
            # let the 413 (not a 500) reach the caller unchanged.
            if staging_dir.exists():
                delete_tree(staging_dir)
            raise
        except (ValueError, OSError) as exc:
            if staging_dir.exists():
                delete_tree(staging_dir)
            logger.exception("Failed to extract plugin zip to staging dir")
            raise HTTPException(status_code=500, detail="Failed to extract plugin.") from exc
        except Exception as exc:
            if staging_dir.exists():
                delete_tree(staging_dir)
            logger.exception("Unexpected error during plugin extraction")
            raise HTTPException(status_code=500, detail="Failed to extract plugin.") from exc

    # 7. Refresh plugins in memory
    from app.tts_server import server as _server

    _server.load_plugins(plugins_dir)

    return {
        "ok": True,
        "message": f"Successfully imported plugin {engine_id}",
        "engine_id": engine_id,
    }


def preview_plugin_zip(*, content: bytes, filename: str | None, plugins_dir: Path) -> dict[str, Any]:
    """Stage a plugin zip and return manifest metadata + requirements WITHOUT installing."""
    import io
    import json
    import zipfile
    import uuid

    if not filename or not filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Only .zip files are supported.")

    try:
        zf = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="Invalid zip file.") from exc

    with zf:
        # Size ceilings (issue #219a) before anything else touches the archive.
        members = _reject_oversized_zip(zf)
        _validate_member_paths(members)

        manifest_names = [m.filename for m in members if m.filename.lower() == "manifest.json"]
        if not manifest_names:
            raise HTTPException(status_code=400, detail="Plugin zip is missing manifest.json")

        # Bounded reads happen OUTSIDE the surrounding try/except blocks below:
        # HTTPException is an Exception subclass, so a 413 raised by
        # _safe_read_member inside one of those would be swallowed and
        # reported as a 400 "invalid" (or silently dropped, for requirements).
        manifest_bytes = _safe_read_member(
            zf, zf.getinfo(manifest_names[0]), max_bytes=MAX_PLUGIN_CONFIG_FILE_BYTES, what="manifest.json"
        )
        try:
            manifest_data = json.loads(manifest_bytes.decode("utf-8"))
        except Exception as exc:
            logger.exception("Failed to parse manifest.json in plugin zip")
            raise HTTPException(status_code=400, detail="Invalid manifest.json.") from exc

        schema_names = [m.filename for m in members if m.filename.lower() == "settings_schema.json"]
        if schema_names:
            schema_bytes = _safe_read_member(
                zf, zf.getinfo(schema_names[0]), max_bytes=MAX_PLUGIN_CONFIG_FILE_BYTES, what="settings_schema.json"
            )
            try:
                schema_data = json.loads(schema_bytes.decode("utf-8"))
                if not isinstance(schema_data, dict):
                    raise ValueError("settings_schema.json must be a dictionary (object) at the root.")
            except Exception as exc:
                logger.exception("Failed to parse settings_schema.json in plugin zip")
                raise HTTPException(status_code=400, detail="Invalid settings_schema.json.") from exc

        engine_id = manifest_data.get("engine_id")
        if not engine_id:
            raise HTTPException(status_code=400, detail="manifest.json missing engine_id")

        if not is_valid_engine_id(engine_id):
            raise HTTPException(status_code=400, detail="Invalid engine_id in uploaded plugin manifest.")

        _validate_zip_manifest(manifest_data, engine_id)

        target_folder = f"tts_{engine_id}"
        target_dir = plugins_dir / target_folder
        clear_leftover_folder(plugins_dir, target_dir)

        # Read requirements before extraction — we only need the text content.
        req_text = ""
        req_names = [m.filename for m in members if m.filename.lower() == "requirements.txt"]
        if req_names:
            req_bytes = _safe_read_member(
                zf, zf.getinfo(req_names[0]), max_bytes=MAX_PLUGIN_CONFIG_FILE_BYTES, what="requirements.txt"
            )
            try:
                req_text = req_bytes.decode("utf-8", errors="replace")
            except Exception:
                pass

        requirements = _parse_requirements(req_text)

        # Extract to staging but do NOT rename to final location yet.
        token = uuid.uuid4().hex
        staging_dir = plugins_dir / f".preview_{token}"
        try:
            staging_dir.mkdir(parents=True)
            _safe_extractall(zf, members, staging_dir, max_total_bytes=MAX_PLUGIN_UNCOMPRESSED_BYTES)

            staging_resolved = staging_dir.resolve()
            for extracted in staging_dir.rglob("*"):
                if not extracted.resolve().is_relative_to(staging_resolved):
                    raise ValueError(f"Extracted path escapes staging dir: {extracted}")
        except HTTPException:
            if staging_dir.exists():
                delete_tree(staging_dir)
            raise
        except (ValueError, OSError) as exc:
            if staging_dir.exists():
                delete_tree(staging_dir)
            logger.exception("Failed to extract plugin zip to staging dir (preview)")
            raise HTTPException(status_code=500, detail="Failed to stage plugin.") from exc
        except Exception as exc:
            if staging_dir.exists():
                delete_tree(staging_dir)
            logger.exception("Unexpected error during plugin preview extraction")
            raise HTTPException(status_code=500, detail="Failed to stage plugin.") from exc

    display_name = manifest_data.get("display_name") or engine_id
    version = manifest_data.get("version") or None

    with _staging_lock:
        _staging[token] = {
            "staging_dir": staging_dir,
            "engine_id": engine_id,
            "display_name": display_name,
            "version": version,
            "requirements": requirements,
        }

    return {
        "ok": True,
        "engine_id": engine_id,
        "display_name": display_name,
        "version": version,
        "requirements": requirements,
        "staging_token": token,
    }


def preview_github_repo(*, git_url: str, plugins_dir: Path, commit: str | None = None) -> dict[str, Any]:
    """Stage a GitHub plugin repo and return manifest metadata + requirements WITHOUT installing.

    ``commit`` pins the checkout to one exact commit (an official registry entry
    supplies it); without it the repo's default branch is staged.
    """
    return _clone_and_stage(_normalize_github_repo_url(git_url), plugins_dir, commit=commit)


_COMMIT_RE = re.compile(r"[0-9a-f]{40}")


# Variables that point git at a specific repository. Inherited from a launching
# shell or hook, they would redirect staging commands away from the staged clone.
_GIT_REPO_ENV_VARS = (
    "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_NAMESPACE", "GIT_PREFIX",
)


def _isolated_git_env() -> dict[str, str]:
    import os

    return {k: v for k, v in os.environ.items() if k not in _GIT_REPO_ENV_VARS}


def _checkout_pinned_commit(staging_dir: Path, commit: str) -> None:
    """Detach ``staging_dir`` at exactly ``commit`` or raise a 400.

    The clone is made without a checkout so no file from the branch tip is ever
    written. HEAD is read back afterwards, so a ref that merely resolves
    somewhere else cannot pass for the pinned commit.
    """
    import subprocess

    if not _COMMIT_RE.fullmatch(commit):
        raise HTTPException(status_code=400, detail="Pinned commit must be a full 40-character SHA.")
    checkout = subprocess.run(
        ["git", "-C", str(staging_dir), "checkout", "--detach", commit],
        capture_output=True, text=True, check=False, timeout=120, env=_isolated_git_env(),
    )
    head = subprocess.run(
        ["git", "-C", str(staging_dir), "rev-parse", "HEAD"],
        capture_output=True, text=True, check=False, timeout=30, env=_isolated_git_env(),
    )
    if checkout.returncode != 0 or head.returncode != 0 or head.stdout.strip() != commit:
        logger.error("Pinned commit %s not available in staged repo: %s", commit, (checkout.stderr or "").strip()[-2000:])
        raise HTTPException(status_code=400, detail="The pinned commit is not available in the GitHub repository.")


def _clone_and_stage(
    git_url: str, plugins_dir: Path, commit: str | None = None, *, replacing: bool = False
) -> dict[str, Any]:
    """Clone an already-validated git URL into a ``.preview_*`` staging dir.

    Post-validation body of :func:`preview_github_repo` — callers MUST pass a
    URL that already went through :func:`_normalize_github_repo_url` (tests
    exercise this seam with local ``file://`` fixture repos; production input
    never bypasses validation).
    """
    import json
    import uuid
    import subprocess
    from app.tts_server.plugin_loader import _validate_manifest, PluginLoadError

    token = uuid.uuid4().hex
    staging_dir = plugins_dir / f".preview_{token}"

    try:
        # 1. Clone the repository into the staging directory
        staging_dir.mkdir(parents=True)
        if commit is None:
            # Using depth=1 for shallow clone to be faster and save disk space
            cmd = ["git", "clone", "--depth", "1", git_url, str(staging_dir)]
        else:
            # A pinned commit may sit behind the branch tip, so history is needed.
            cmd = ["git", "clone", "--no-checkout", git_url, str(staging_dir)]
        result = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=120, env=_isolated_git_env())
        if result.returncode != 0:
            output = "\n".join(part.strip() for part in (result.stderr, result.stdout) if part and part.strip())
            logger.error("Git clone failed for %s: %s", git_url, output[-4000:])
            raise HTTPException(status_code=400, detail="Failed to clone GitHub repository.")

        if commit is not None:
            _checkout_pinned_commit(staging_dir, commit)

        _reject_staging_symlinks(staging_dir)

        # 2. Check for manifest.json
        manifest_path = staging_dir / "manifest.json"
        if not manifest_path.is_file():
            raise HTTPException(status_code=400, detail="Repository is missing manifest.json")

        try:
            manifest_data = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception as exc:
            logger.exception("Failed to parse manifest.json from GitHub repo")
            raise HTTPException(status_code=400, detail="Invalid manifest.json.") from exc

        # 2b. Check for optional settings_schema.json
        schema_path = staging_dir / "settings_schema.json"
        if schema_path.is_file():
            try:
                schema_data = json.loads(schema_path.read_text(encoding="utf-8"))
                if not isinstance(schema_data, dict):
                    raise ValueError("settings_schema.json must be a dictionary (object) at the root.")
            except Exception as exc:
                logger.exception("Failed to parse settings_schema.json from GitHub repo")
                raise HTTPException(status_code=400, detail="Invalid settings_schema.json.") from exc

        preview_engine_id = str(manifest_data.get("engine_id") or "").strip()
        preview_folder_name = f"tts_{preview_engine_id}" if preview_engine_id else staging_dir.name
        try:
            _validate_manifest(manifest=manifest_data, folder_name=preview_folder_name)
        except PluginLoadError as exc:
            logger.warning("GitHub plugin manifest validation failed: %s", exc)
            raise HTTPException(status_code=400, detail="Plugin manifest failed validation.") from exc

        engine_id = preview_engine_id

        target_folder = f"tts_{engine_id}"
        target_dir = plugins_dir / target_folder
        # An update stages beside the install it will replace.
        if not replacing:
            clear_leftover_folder(plugins_dir, target_dir)

        # 4. Parse requirements
        req_text = ""
        req_path = staging_dir / "requirements.txt"
        if req_path.is_file():
            try:
                req_text = req_path.read_text(encoding="utf-8", errors="replace")
            except Exception:
                pass

        requirements = _parse_requirements(req_text)

    except HTTPException:
        if staging_dir.exists():
            delete_tree(staging_dir, ignore_errors=True)
        raise
    except subprocess.TimeoutExpired as exc:
        if staging_dir.exists():
            delete_tree(staging_dir, ignore_errors=True)
        logger.warning("Git clone timed out for %s", git_url)
        raise HTTPException(status_code=408, detail="Timed out while cloning GitHub repository.") from exc
    except Exception as exc:
        if staging_dir.exists():
            delete_tree(staging_dir, ignore_errors=True)
        logger.exception("Unexpected error during GitHub plugin preview clone")
        raise HTTPException(status_code=500, detail="Failed to stage GitHub plugin.") from exc

    display_name = manifest_data.get("display_name") or engine_id
    version = manifest_data.get("version") or None

    with _staging_lock:
        _staging[token] = {
            "staging_dir": staging_dir,
            "engine_id": engine_id,
            "display_name": display_name,
            "version": version,
            "requirements": requirements,
        }

    return {
        "ok": True,
        "engine_id": engine_id,
        "display_name": display_name,
        "version": version,
        "requirements": requirements,
        "staging_token": token,
        # Set only for a pinned stage; _checkout_pinned_commit verified HEAD is this commit.
        "commit": commit,
    }


def confirm_staged_plugin(*, token: str, plugins_dir: Path) -> dict[str, Any]:
    """Complete a staged plugin import.

    Moves the staging directory to the final plugin location and loads the plugin.
    The staging entry is removed regardless of outcome.
    """
    if not re.fullmatch(r"[0-9a-f]{32}", token):
        raise HTTPException(status_code=400, detail="Invalid staging token.")

    with _staging_lock:
        entry = _staging.pop(token, None)

    if entry is None:
        raise HTTPException(status_code=404, detail="Staging token not found or already used.")

    staging_dir: Path = entry["staging_dir"]
    engine_id: str = entry["engine_id"]
    target_dir = plugins_dir / f"tts_{engine_id}"

    try:
        clear_leftover_folder(plugins_dir, target_dir)
    except HTTPException:
        if staging_dir.exists():
            delete_tree(staging_dir)
        raise

    try:
        staging_dir.rename(target_dir)
    except OSError as exc:
        if staging_dir.exists():
            delete_tree(staging_dir)
        logger.exception("Failed to move staging dir to target for engine %s", engine_id)
        raise HTTPException(status_code=500, detail="Failed to install plugin.") from exc

    from app.tts_server import server as _server

    _server.load_plugins(plugins_dir)

    return {
        "ok": True,
        "message": f"Successfully imported plugin {engine_id}",
        "engine_id": engine_id,
    }


def cancel_staged_plugin(*, token: str) -> dict[str, Any]:
    """Discard a staged plugin import and clean up the staging directory."""
    if not re.fullmatch(r"[0-9a-f]{32}", token):
        raise HTTPException(status_code=400, detail="Invalid staging token.")

    with _staging_lock:
        entry = _staging.pop(token, None)

    if entry is None:
        # Already consumed or never existed — treat as success (idempotent cancel).
        return {"ok": True, "message": "Staging token not found (already cancelled or consumed)."}

    staging_dir: Path = entry["staging_dir"]
    if staging_dir.exists():
        try:
            delete_tree(staging_dir)
        except OSError as exc:
            logger.warning("Failed to remove staging dir %s: %s", staging_dir, exc)

    return {"ok": True, "message": "Staging cancelled."}


def _forget_plugin_modules(folder_name: str) -> None:
    """Drop the plugin's imported modules so the replaced folder's code is not reused."""
    import sys

    package = f"_tts_plugin_{folder_name}"
    for name in [n for n in sys.modules if n == package or n.startswith(f"{package}.")]:
        sys.modules.pop(name, None)


def _load_one(plugins_dir: Path, folder: str, others: dict[str, str]) -> Any | None:
    """Load ``folder`` and return its plugin when it is usable, else None."""
    from app.tts_server.plugin_loader import discover_plugins

    _forget_plugin_modules(folder)
    loaded = discover_plugins(plugins_dir, only_folders={folder}, known_engine_ids=others)
    if len(loaded) == 1 and loaded[0].engine is not None and not loaded[0].load_error:
        return loaded[0]
    for plugin in loaded:
        _shutdown_quietly(plugin)
    return None


def _shutdown_quietly(plugin: Any) -> None:
    if getattr(plugin, "engine", None) is None:
        return
    try:
        plugin.engine.shutdown()
    except Exception:
        logger.debug("shutdown() raised for %s", plugin.folder_name)


def _restore_previous(
    plugins_dir: Path, folder: str, target: Path, backup: Path, others: dict[str, str], *, moved: bool
) -> Any | None:
    """Put the old folder back where the update took it from, and load it."""
    if moved:
        # The old install is the backup, so whatever is at the target is the new one.
        _swap_in_backup(plugins_dir, target, backup)
    return _load_one(plugins_dir, folder, others)


def update_installed_plugin(
    *, engine_id: str, git_url: str, commit: str, plugins_dir: Path, version: str | None = None
) -> dict[str, Any]:
    """Replace an installed plugin with ``commit`` of its repository, keeping the old one until the new one loads.

    Settings, keys and other plugin data live outside the plugin folder and are
    not touched. Refused while a render runs. When the new version does not
    load, the old folder is put back and loaded again.
    """
    import json

    from app.engines.official_registry import version_tuple
    from app.tts_server import server as _server
    from app.tts_server.plugin_manifest import _check_dependencies

    if not is_valid_engine_id(engine_id):
        raise HTTPException(status_code=400, detail="Invalid engine id.")
    if is_built_in(engine_id):
        raise HTTPException(status_code=403, detail="Built-in engines update with Studio.")
    if not commit or not _COMMIT_RE.fullmatch(commit):
        raise HTTPException(status_code=400, detail="Pinned commit must be a full 40-character SHA.")
    url = _normalize_github_repo_url(git_url)
    folder = f"tts_{engine_id}"
    # Before the containment guard, which follows links: a linked backup would be deleted through.
    # Found by listing, so no path is built from the engine id ahead of the guard.
    backup_name = f"{UPDATE_BACKUP_PREFIX}{folder}"
    for entry in plugins_dir.iterdir() if plugins_dir.is_dir() else ():
        if entry.name == backup_name and entry.is_symlink():
            entry.unlink()
    try:
        target = secure_join_flat(plugins_dir, folder)
        backup = secure_join_flat(plugins_dir, backup_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid engine id.") from exc
    # The guard resolves links, so a different name means the folder was a symlink.
    if target.name != folder or not (target / "manifest.json").is_file():
        raise HTTPException(status_code=404, detail="This engine is not installed.")
    if _server.is_rendering():
        raise HTTPException(status_code=409, detail=UPDATE_BUSY_DETAIL)

    # An install that never loaded, with its backup still here: the backup is the only good copy.
    if (target / UPDATE_UNVERIFIED_MARKER).exists() and backup.exists():
        raise HTTPException(status_code=500, detail=UPDATE_NOT_RESTORED_DETAIL)

    staged = _clone_and_stage(url, plugins_dir, commit=commit, replacing=True)
    with _staging_lock:
        entry = _staging.pop(staged["staging_token"])
    staging_dir: Path = entry["staging_dir"]
    try:
        if staged["engine_id"] != engine_id:
            raise HTTPException(status_code=400, detail="That repository holds a different engine.")
        offered = version_tuple(staged["version"])
        try:
            have = version_tuple(json.loads((target / "manifest.json").read_text(encoding="utf-8")).get("version"))
        except (OSError, ValueError, AttributeError):
            have = None
        if offered is None or have is None or offered <= have or (version and offered != version_tuple(version)):
            raise HTTPException(status_code=409, detail="The repository does not hold the promised newer version.")
        # As the loader does: an "external" engine's packages are not installed in this environment.
        manifest = json.loads((staging_dir / "manifest.json").read_text(encoding="utf-8"))
        if manifest.get("dependency_check") != "external":
            deps_ok, _missing = _check_dependencies(staging_dir, strict=True)
            if not deps_ok:
                raise HTTPException(status_code=409, detail=UPDATE_NEEDS_PACKAGES_DETAIL)
        with _update_lock:
            old, others = _server.take_plugin_for_update(engine_id)
            if old is None:
                raise HTTPException(status_code=409, detail=UPDATE_BUSY_DETAIL)
            listed = None
            new = None
            moved = False
            updated = False
            try:
                try:
                    _shutdown_quietly(old)
                    if backup.exists():
                        _discard_folder(plugins_dir, backup)
                    (staging_dir / UPDATE_UNVERIFIED_MARKER).write_text("", encoding="utf-8")
                    target.rename(backup)
                    moved = True
                    staging_dir.rename(target)
                    new = _load_one(plugins_dir, folder, others)
                    if new is not None and new.engine_id == engine_id:
                        (target / UPDATE_UNVERIFIED_MARKER).unlink()
                        listed, updated = new, True
                except Exception:
                    logger.exception("Update of %s failed", engine_id)
                if not updated:
                    _shutdown_quietly(new)
                    try:
                        listed = _restore_previous(plugins_dir, folder, target, backup, others, moved=moved)
                    except Exception as exc:
                        logger.exception("Update of %s failed and the old version could not be put back", engine_id)
                        raise HTTPException(status_code=500, detail=UPDATE_NOT_RESTORED_DETAIL) from exc
            finally:
                # Always: a slot left behind keeps the engine unlisted until a restart.
                _server.put_plugin_back(old, listed)
            if not updated:
                if listed is None:
                    raise HTTPException(status_code=500, detail=UPDATE_NOT_RESTORED_DETAIL)
                raise HTTPException(status_code=500, detail=UPDATE_FAILED_DETAIL)
            _discard_folder(plugins_dir, backup)
    finally:
        if staging_dir.exists():
            delete_tree(staging_dir, ignore_errors=True)

    return {
        "ok": True,
        "engine_id": engine_id,
        "version": str(listed.manifest.get("version") or ""),
        "previous_version": str(old.manifest.get("version") or ""),
        "commit": commit,
    }
