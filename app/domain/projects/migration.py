from __future__ import annotations
import filecmp
import json
import logging
import os
import shutil
import uuid
from pathlib import Path
from typing import List, Dict, Any

from app.core import config
from app.db.chapters import list_chapters, update_chapter
from .manifest import load_project_manifest, save_project_manifest, CURRENT_STORAGE_VERSION, PROJECT_MANIFEST_FILENAME


logger = logging.getLogger(__name__)


def _load_project_manifest_with_v1_fallback(project_dir: Path) -> Dict[str, Any]:
    """Loads the project manifest, falling back to version 1 if missing for migration."""
    manifest = load_project_manifest(project_dir)
    if not manifest:
        return {"version": 1}
    return manifest


def _same_content(first: str, second: str) -> bool:
    return os.path.getsize(first) == os.path.getsize(second) and filecmp.cmp(first, second, shallow=False)


def _unlink_quietly(path: str) -> None:
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


def _remove_if_empty(directory: str) -> None:
    try:
        os.rmdir(directory)
    except OSError:
        pass


def _relocate_file(src_path: str, dest_path: str, fallback_path: str | None = None) -> str | None:
    """Move a file so the source is only removed once the destination holds its data.

    Within one device this is a hard link followed by an unlink: atomic, it refuses to
    overwrite, and a kill in between leaves two names for one file that a re-run finishes.
    Across devices the data is copied to a uniquely named temp file, compared with the
    source, and renamed into place before the source goes. Returns the final path, or None
    when the source was left alone.
    """
    for target in (dest_path, fallback_path):
        if target is None:
            continue
        if not os.path.exists(src_path):
            # Another run already moved it.
            return target if os.path.exists(target) else None
        if not os.path.exists(target):
            try:
                _place_file(src_path, target)
            except FileExistsError:
                pass  # a concurrent run placed it; compare below
            else:
                _unlink_quietly(src_path)
                return target
        if _same_content(src_path, target):
            _unlink_quietly(src_path)
            return target
    logger.warning("Left legacy file in place, destination already holds different data: %s", src_path)
    return None


def _place_file(src_path: str, target: str) -> None:
    """Put the source's data at ``target`` without ever replacing an existing file.

    Raises FileExistsError when ``target`` is already there.
    """
    try:
        os.link(src_path, target)
    except FileExistsError:
        raise
    except OSError:
        # Different device or a filesystem without hard links.
        _copy_verified(src_path, target)


def _copy_verified(src_path: str, target: str) -> None:
    # Unique per copy so a concurrent run can never truncate or reuse another's partial file.
    partial = f"{target}.{uuid.uuid4().hex}.part"
    try:
        shutil.copyfile(src_path, partial)
        if not _same_content(src_path, partial):
            raise OSError(f"Copy of {src_path} did not verify")
        try:
            os.link(partial, target)  # refuses to replace an existing file
        except FileExistsError:
            raise
        except OSError:
            # No hard links here: the best available guard is a check just before the rename.
            if os.path.exists(target):
                raise FileExistsError(target)
            os.replace(partial, target)
    finally:
        _unlink_quietly(partial)


def project_needs_v2_migration(project_dir: Path) -> bool:
    """Same test migrate_project_to_v2 applies: only a readable v1 manifest, or no manifest
    plus legacy audio/ or text/ folders, is work. Anything else is skipped."""
    root = os.fspath(project_dir)
    manifest_path = os.path.join(root, PROJECT_MANIFEST_FILENAME)
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                manifest = json.load(f)
        except (OSError, ValueError):
            logger.warning("Project %s has an unreadable project.json; it is skipped and left untouched", os.path.basename(root))
            return False
        return isinstance(manifest, dict) and int(manifest.get("version", 1)) < CURRENT_STORAGE_VERSION
    return any(os.path.isdir(os.path.join(root, legacy)) for legacy in ("audio", "text"))


def _warn_about_leftovers(project_id: str, folders: List[str]) -> None:
    """Name any files still in the legacy folders so nothing stays hidden."""
    leftovers: List[str] = []
    for folder in folders:
        if folder and os.path.isdir(folder):
            leftovers.extend(f"{os.path.basename(folder)}/{name}" for name in sorted(os.listdir(folder)))
    if leftovers:
        shown = ", ".join(leftovers[:20])
        more = f" and {len(leftovers) - 20} more" if len(leftovers) > 20 else ""
        logger.warning(
            "Project %s: %d file(s) in the old audio/ or text/ folders were not recognised and were left in place: %s%s",
            project_id, len(leftovers), shown, more,
        )


def _resolved_voice_dir(profile_name: Any) -> str | None:
    """Real path of the v2 voice folder a profile name renders with, or None."""
    from app.db.speaker_paths import resolve_existing_profile_dir

    if not isinstance(profile_name, str) or not profile_name.strip():
        return None
    try:
        resolved = resolve_existing_profile_dir(config.VOICES_DIR, profile_name.strip())
    except ValueError:
        return None
    return os.path.realpath(resolved) if resolved else None


def _canonical_profile_name(profile_name: Any) -> str | None:
    """The name the voice list shows for the folder a v1 reference renders with.

    A ``Default`` variant is listed under the voice name, any other variant as
    ``<voice> - <variant>``. None when the reference resolves to nothing.
    """
    resolved = _resolved_voice_dir(profile_name)
    if resolved is None:
        return None
    variant = os.path.basename(resolved)
    voice = os.path.basename(os.path.dirname(resolved))
    return voice if variant == "Default" else f"{voice} - {variant}"


# Tables whose speaker_profile_name names a voice, with how each row belongs to a project.
_VOICE_REFERENCE_QUERIES = (
    ("projects", "SELECT id, speaker_profile_name FROM projects WHERE id = ?"),
    ("chapters", "SELECT id, speaker_profile_name FROM chapters WHERE project_id = ?"),
    ("characters", "SELECT id, speaker_profile_name FROM characters WHERE project_id = ?"),
    (
        "chapter_segments",
        "SELECT s.id, s.speaker_profile_name FROM chapter_segments s JOIN chapters c ON s.chapter_id = c.id WHERE c.project_id = ?",
    ),
)


def canonicalize_v1_voice_references(project_id: str) -> int:
    """Rewrite a v1 project's voice references to the names the 2.0 voice list shows, once.

    v1 referred to voices by folder name ("Studio Narrator") or by a speaker
    name ("Male"). After the voice migration those resolve to a variant folder
    whose listed name differs ("Studio Narrator - Dramatic", "Male - Young"), and
    the 2.0 pickers and engine checks match names exactly. A reference is
    rewritten only when it resolves to an existing voice folder, so it renders
    with exactly the voice it had; one that resolves to nothing is left as it is.
    Returns how many references were rewritten.
    """
    from app.db.core import _db_lock, get_connection

    changed = 0
    cache: Dict[str, str | None] = {}
    with _db_lock:
        with get_connection() as conn:
            for table, query in _VOICE_REFERENCE_QUERIES:
                updates = []
                for row in conn.execute(query, (project_id,)).fetchall():
                    current = row["speaker_profile_name"]
                    if not isinstance(current, str) or not current.strip():
                        continue
                    if current not in cache:
                        cache[current] = _canonical_profile_name(current)
                    canonical = cache[current]
                    if canonical and canonical != current:
                        updates.append((canonical, row["id"]))
                if updates:
                    conn.executemany(f"UPDATE {table} SET speaker_profile_name = ? WHERE id = ?", updates)
                    changed += len(updates)
            if changed:
                conn.commit()
    if changed:
        logger.info("Project %s: %d voice reference(s) renamed to the voice list's names.", project_id, changed)
    return changed


def clear_v1_copied_line_voices(project_id: str) -> int:
    """Clear line voices v1 copied from the line's character, once, at the v1 upgrade.

    v1 stored the character's voice on every attributed line ("Male - Young"),
    which 2.0 counts as a one-line override. A line's voice is cleared only when
    the line has a character and both names resolve to the same existing voice
    folder, so the line renders with exactly the voice it had. Anything that
    does not resolve, or resolves elsewhere, is kept as the user's override.
    Returns how many lines were cleared.
    """
    from app.db.core import _db_lock, get_connection

    with _db_lock:
        with get_connection() as conn:
            rows = conn.execute(
                """
                SELECT s.id, s.speaker_profile_name AS line_voice,
                       ch.speaker_profile_name AS character_voice
                FROM chapter_segments s
                JOIN chapters c ON s.chapter_id = c.id
                JOIN characters ch ON s.character_id = ch.id
                WHERE c.project_id = ?
                  AND s.speaker_profile_name IS NOT NULL AND TRIM(s.speaker_profile_name) != ''
                  AND ch.speaker_profile_name IS NOT NULL AND TRIM(ch.speaker_profile_name) != ''
                """,
                (project_id,),
            ).fetchall()
            cache: Dict[str, str | None] = {}

            def resolve(name: str) -> str | None:
                if name not in cache:
                    cache[name] = _resolved_voice_dir(name)
                return cache[name]

            cleared = [
                (row["id"],)
                for row in rows
                if resolve(row["line_voice"]) is not None
                and resolve(row["line_voice"]) == resolve(row["character_voice"])
            ]
            if cleared:
                conn.executemany("UPDATE chapter_segments SET speaker_profile_name = NULL WHERE id = ?", cleared)
                conn.commit()
    if cleared:
        logger.info("Project %s: %d line(s) now follow their character's voice (v1 copied it onto each line).", project_id, len(cleared))
    return len(cleared)


def migrate_project_to_v2(project_id: str) -> bool:
    """Migrates a project from flat v1 layout to nested v2 chapter folders."""
    from app.storage.manager import get_storage_manager
    storage = get_storage_manager()
    try:
        ctx = storage.get_project_context(project_id)
        project_dir = ctx.root
    except ValueError:
        logger.warning("Skipping project migration for invalid project id: %r", project_id)
        return False

    if not project_dir.exists() or not storage.is_safe(project_dir):
        logger.warning("Skipping project migration for missing or unsafe directory: %r", project_id)
        return False
    manifest_path = os.path.join(os.fspath(project_dir), PROJECT_MANIFEST_FILENAME)
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                if not isinstance(json.load(f), dict):
                    raise ValueError("manifest is not an object")
        except (OSError, ValueError):
            logger.warning("Skipping project %s: project.json is unreadable and is left untouched", project_id)
            return False
    elif not any(os.path.isdir(os.path.join(os.fspath(project_dir), legacy)) for legacy in ("audio", "text")):
        logger.warning("Skipping project %s: no manifest and no v1 folders, not treating it as v1", project_id)
        return False
    manifest = _load_project_manifest_with_v1_fallback(project_dir)

    current_version = int(manifest.get("version", 1))

    # If version is current, we might still need to backfill missing metadata (Milestone 3)
    if current_version >= CURRENT_STORAGE_VERSION:
        if all(manifest.get(k) for k in ["title", "author", "series", "created_at"]):
            return True
        logger.info("Backfilling missing metadata for project %s", project_id)
    else:
        logger.info("Migrating project %s to storage version %s", project_id, CURRENT_STORAGE_VERSION)

    try:
        chapters = list_chapters(project_id)

        # Derive string forms of the project dir and projects root for the legacy
        # path-containment checks further down in the file-move loops.
        project_dir_path = os.path.abspath(os.path.realpath(os.fspath(project_dir)))
        from app.core import config as _cfg
        _projects_root = os.path.abspath(os.path.realpath(os.fspath(_cfg.PROJECTS_DIR)))
        projects_root_prefix = _projects_root if _projects_root.endswith(os.sep) else _projects_root + os.sep

        # Resolve legacy dirs as proven strings
        audio_root = os.path.abspath(os.path.realpath(os.path.join(project_dir_path, "audio")))
        if not audio_root.startswith(project_dir_path + os.sep):
            audio_root = None

        text_root = os.path.abspath(os.path.realpath(os.path.join(project_dir_path, "text")))
        if not text_root.startswith(project_dir_path + os.sep):
            text_root = None

        for chap in chapters:
            chapter_id = chap["id"]

            # Rule 9: Prove containment for dynamic chapter folder
            nested_dir_path = os.path.abspath(
                os.path.normpath(os.path.join(project_dir_path, "chapters", chapter_id))
            )
            if not nested_dir_path.startswith(project_dir_path + os.sep):
                logger.warning("Skipping malicious chapter ID: %r", chapter_id)
                continue

            if not os.path.exists(nested_dir_path):
                os.makedirs(nested_dir_path, exist_ok=True)

            segments_dir_path = os.path.abspath(
                os.path.normpath(os.path.join(nested_dir_path, "segments"))
            )
            if not segments_dir_path.startswith(nested_dir_path + os.sep):
                logger.warning("Skipping malicious segments path for chapter: %r", chapter_id)
                continue

            if not os.path.exists(segments_dir_path):
                os.makedirs(segments_dir_path, exist_ok=True)

            nested_root_prefix = nested_dir_path if nested_dir_path.endswith(os.sep) else nested_dir_path + os.sep

            # 1. Move text files
            if text_root and os.path.isdir(text_root):
                text_root_prefix = text_root if text_root.endswith(os.sep) else text_root + os.sep
                for text_index, cand_name in enumerate([f"{chapter_id}.txt", f"{chapter_id}_0.txt"]):
                    src_path = None
                    # Rule 8: Enumerate trusted root and match by entry.name
                    for entry in os.scandir(text_root):
                        if entry.is_file() and entry.name == cand_name:
                            candidate_src_path = os.path.abspath(os.path.realpath(entry.path))
                            if (
                                candidate_src_path != text_root
                                and candidate_src_path.startswith(text_root_prefix)
                                and candidate_src_path.startswith(projects_root_prefix)
                            ):
                                src_path = candidate_src_path
                            break

                    if src_path and os.path.exists(src_path):
                        dest_filename = "chapter.txt"
                        dest_path = os.path.abspath(os.path.normpath(os.path.join(nested_dir_path, dest_filename)))
                        if not dest_path.startswith(nested_root_prefix) or not dest_path.startswith(projects_root_prefix):
                            continue

                        fallback_filename = f"legacy_text_{text_index}.txt"
                        fallback_path = os.path.abspath(os.path.normpath(os.path.join(nested_dir_path, fallback_filename)))
                        if not (fallback_path.startswith(nested_root_prefix) and fallback_path.startswith(projects_root_prefix)):
                            fallback_path = None
                        _relocate_file(src_path, dest_path, fallback_path)

            # 2. Move main audio files
            if audio_root and os.path.isdir(audio_root):
                audio_root_prefix = audio_root if audio_root.endswith(os.sep) else audio_root + os.sep
                for ext in [".wav", ".mp3", ".m4a"]:
                    for audio_index, cand_name in enumerate([f"{chapter_id}{ext}", f"{chapter_id}_0{ext}"]):
                        src_path = None
                        # Rule 8: Enumerate trusted root
                        for entry in os.scandir(audio_root):
                            if entry.is_file() and entry.name == cand_name:
                                candidate_src_path = os.path.abspath(os.path.realpath(entry.path))
                                if (
                                    candidate_src_path != audio_root
                                    and candidate_src_path.startswith(audio_root_prefix)
                                    and candidate_src_path.startswith(projects_root_prefix)
                                ):
                                    src_path = candidate_src_path
                                break

                        if src_path and os.path.exists(src_path):
                            dest_filename = f"chapter{ext}"
                            dest_path = os.path.abspath(os.path.normpath(os.path.join(nested_dir_path, dest_filename)))
                            if not dest_path.startswith(nested_root_prefix) or not dest_path.startswith(projects_root_prefix):
                                continue

                            fallback_filename = f"legacy_audio_{audio_index}{ext}"
                            fallback_path = os.path.abspath(os.path.normpath(os.path.join(nested_dir_path, fallback_filename)))
                            if not (fallback_path.startswith(nested_root_prefix) and fallback_path.startswith(projects_root_prefix)):
                                fallback_path = None
                            _relocate_file(src_path, dest_path, fallback_path)

            # 2b. Point the chapter row at the moved file; v1 stored the flat name there.
            recorded_name = os.path.basename(str(chap.get("audio_file_path") or ""))
            for ext in [".wav", ".mp3", ".m4a"]:
                if recorded_name in (f"{chapter_id}{ext}", f"{chapter_id}_0{ext}"):
                    moved_name = f"chapter{ext}"
                    legacy_still_there = audio_root and os.path.exists(os.path.join(audio_root, recorded_name))
                    if not legacy_still_there and os.path.exists(os.path.join(nested_dir_path, moved_name)):
                        update_chapter(chapter_id, audio_file_path=moved_name)

            # 3. Move segment audio files (chunk_*.wav, seg_*.wav)
            from app.db.core import get_connection
            from app.db.segments import update_segment
            # Raw rows: get_chapter_segments self-heals "done" rows whose file is not in
            # the v2 segments folder yet, which is exactly the state before this move.
            with get_connection() as conn:
                segments = [
                    dict(row) for row in conn.execute(
                        "SELECT id, audio_file_path FROM chapter_segments WHERE chapter_id = ? ORDER BY segment_order",
                        (chapter_id,),
                    ).fetchall()
                ]
            for segment_index, seg in enumerate(segments):
                sid = str(seg["id"])
                # v1.3 to v1.7 wrote seg_<id>.wav; later v1 builds wrote chunk_<id>.wav.
                legacy_names = (f"chunk_{sid}.wav", f"seg_{sid}.wav")
                src_path = None
                if audio_root and os.path.isdir(audio_root):
                    audio_root_prefix = audio_root if audio_root.endswith(os.sep) else audio_root + os.sep
                    # Rule 8: Enumerate trusted root
                    for entry in os.scandir(audio_root):
                        if entry.is_file() and entry.name in legacy_names:
                            candidate_src_path = os.path.abspath(os.path.realpath(entry.path))
                            if (
                                candidate_src_path != audio_root
                                and candidate_src_path.startswith(audio_root_prefix)
                                and candidate_src_path.startswith(projects_root_prefix)
                            ):
                                src_path = candidate_src_path
                            break

                dest_filename = f"{sid}.wav"
                segments_root_prefix = segments_dir_path if segments_dir_path.endswith(os.sep) else segments_dir_path + os.sep
                dest_path = os.path.abspath(
                    os.path.normpath(os.path.join(segments_dir_path, dest_filename))
                )
                if (
                    dest_path.startswith(segments_root_prefix)
                    and dest_path.startswith(projects_root_prefix)
                ):
                    # Only a row that still names the v1 chunk file is relinked; an
                    # invalidated row (path cleared) must stay unprocessed.
                    row_names_legacy_file = os.path.basename(str(seg.get("audio_file_path") or "")) in legacy_names
                    if src_path and os.path.exists(src_path):
                        moved = _relocate_file(src_path, dest_path) == dest_path
                        if moved and row_names_legacy_file:
                            update_segment(sid, broadcast=False, audio_status="done", audio_file_path=dest_filename)
                    elif row_names_legacy_file and os.path.exists(dest_path):
                        # A previous run was interrupted after the file moved but before the row was updated.
                        update_segment(sid, broadcast=False, audio_status="done", audio_file_path=dest_filename)

        # 3b. Name v1 voice references the way the 2.0 voice list does, then let lines
        # whose voice v1 copied from their character follow the character.
        if current_version < CURRENT_STORAGE_VERSION:
            canonicalize_v1_voice_references(project_id)
            clear_v1_copied_line_voices(project_id)

        # 4. Update manifest
        from app.db.projects import get_project
        p = get_project(project_id)
        if p:
            manifest["title"] = p.get("name")
            manifest["author"] = p.get("author")
            manifest["series"] = p.get("series")
            manifest["created_at"] = p.get("created_at")

        manifest["version"] = CURRENT_STORAGE_VERSION
        if not save_project_manifest(project_dir, manifest):
            logger.error("Could not save the v2 manifest for project %s; legacy files kept", project_id)
            return False

        # 5. Cleanup legacy residues
        # Only empty folders are removed: anything still in them was not moved, so it stays.
        try:
            if audio_root and os.path.isdir(audio_root):
                # Double check: only remove if it's actually the legacy 'audio' dir under project
                if (
                    os.path.basename(audio_root) == "audio"
                    and os.path.abspath(os.path.realpath(os.path.join(audio_root, ".."))) == project_dir_path
                    and audio_root.startswith(projects_root_prefix)
                ):
                    _remove_if_empty(audio_root)
            if text_root and os.path.isdir(text_root):
                if (
                    os.path.basename(text_root) == "text"
                    and os.path.abspath(os.path.realpath(os.path.join(text_root, ".."))) == project_dir_path
                    and text_root.startswith(projects_root_prefix)
                ):
                    _remove_if_empty(text_root)
        except Exception as e:
            logger.warning("Failed to clean up legacy residue for project %s: %s", project_id, e)
        _warn_about_leftovers(project_id, [audio_root, text_root])

        logger.info("Successfully migrated project %s to v2", project_id)
        return True

    except Exception as e:
        logger.error("Failed to migrate project %s to v2: %s", project_id, e, exc_info=True)
        return False
