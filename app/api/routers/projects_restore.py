import json
import logging
import os
import shutil
import time
import uuid

from ...core.config import get_chapter_dir
from ...db import get_chapter, update_chapter
from ...domain.chapters.timing import validate_timing_sidecar, TimingSidecarValidationError
from ...domain.chapters.timing_generator import write_timing_sidecar
from ...utils.pathing import secure_join_flat, safe_stem
from .job_control import chapter_ids_with_active_jobs

logger = logging.getLogger(__name__)

# Safety cap on any single archived member (chapter WAV or timing sidecar)
# read during restore -- not full zip-bomb defense, just a bound against one
# absurdly large member.
MAX_RESTORE_MEMBER_BYTES = 2 * 1024 ** 3  # 2 GB


class ChapterBusyError(Exception):
    """A job started on the chapter after the up-front check."""


class ChapterGoneError(Exception):
    """The chapter row was deleted while the restore was running."""


def restore_chapter(zf, *, filename, project_id, chapter_id, chapter, chapter_info, audio_info) -> None:
    """Restore one chapter's audio (and timing sidecar) from an open backup archive.

    Staging happens beside the live files; nothing live changes until both pieces
    are ready, and a failure at any later step puts the previous state back.
    """
    # A project or chapter deleted since the caller looked must not get its folder back.
    if get_chapter(chapter_id, project_id=project_id) is None:
        raise ChapterGoneError(chapter_id)
    # Destination is built entirely from trusted project_id / chapter_id --
    # never from the arcname string. Reuse the chapter's own recorded audio
    # filename (stem) if it has one, else fall back to the canonical "chapter"
    # stem resolve_chapter_asset_path's own fallback lookup uses. Bundles are
    # WAV-only (backup creation enforces this), so the restored file is always
    # written with a .wav suffix.
    chapter_dir = get_chapter_dir(project_id, chapter_id)
    chapter_dir.mkdir(parents=True, exist_ok=True)
    existing_filename = chapter.get("audio_file_path")
    dest_stem = safe_stem(existing_filename) if existing_filename else "chapter"
    dest_path = secure_join_flat(chapter_dir, f"{dest_stem}.wav")

    staging_id = uuid.uuid4().hex
    partial_path = dest_path.with_name(f"{dest_path.name}.{staging_id}.restore.part")
    timing_dest_path = dest_path.with_suffix(".timing.json")
    staged_timing_path = None
    audio_generated_at = time.time()
    try:
        with zf.open(audio_info) as src, open(partial_path, "wb") as out:
            shutil.copyfileobj(src, out)

        timing_arcname = chapter_info.get("timing_path")
        if timing_arcname:
            try:
                timing_info = zf.getinfo(timing_arcname)
                if timing_info.file_size > MAX_RESTORE_MEMBER_BYTES:
                    raise ValueError(
                        f"timing sidecar {timing_arcname!r} exceeds max restore size ({timing_info.file_size} bytes)"
                    )
                timing_raw = json.loads(zf.read(timing_arcname))
                parsed_timing = validate_timing_sidecar(timing_raw)
            except (KeyError, ValueError, TimingSidecarValidationError):
                logger.warning(
                    "Restore of backup %s: timing sidecar %r for chapter %s failed validation; restoring WAV only",
                    filename, timing_arcname, chapter_id, exc_info=True,
                )
            else:
                staged_timing_path = timing_dest_path.with_name(f"{timing_dest_path.name}.{staging_id}.restore")
                write_timing_sidecar(staged_timing_path, parsed_timing)
                audio_generated_at = parsed_timing.audio_generated_at

        commit_restored_chapter(
            project_id,
            chapter_id,
            dest_path=dest_path,
            staged_audio=partial_path,
            timing_dest=timing_dest_path,
            staged_timing=staged_timing_path,
            audio_generated_at=audio_generated_at,
        )
    finally:
        partial_path.unlink(missing_ok=True)
        if staged_timing_path is not None:
            staged_timing_path.unlink(missing_ok=True)


def _keep_copy(live_path, backup_path) -> None:
    """Keep the current contents of ``live_path`` at ``backup_path`` (hardlink, else a copy)."""
    try:
        os.link(live_path, backup_path)
    except OSError:
        shutil.copyfile(live_path, backup_path)


def _put_back(undo_path, live_path, existed: bool) -> bool:
    """Undo one swap. Returns False (and leaves the undo file) when that fails."""
    try:
        if existed:
            os.replace(undo_path, live_path)
        else:
            live_path.unlink(missing_ok=True)
        return True
    except Exception:
        logger.error(
            "Restore could not put %s back; the previous version is kept at %s",
            live_path, undo_path, exc_info=True,
        )
        return False


def commit_restored_chapter(project_id, chapter_id, *, dest_path, staged_audio, timing_dest, staged_timing, audio_generated_at) -> None:
    """Swap staged audio and timing in and update the row, or leave all three as they were.

    What existed beforehand is recorded first and the failure path undoes only what this
    call actually put in place, so a failed undo copy can never cost the live files. Undo
    files are deleted only once they are no longer needed.
    """
    if chapter_ids_with_active_jobs([chapter_id]):
        raise ChapterBusyError(chapter_id)
    if get_chapter(chapter_id, project_id=project_id) is None:
        raise ChapterGoneError(chapter_id)

    audio_existed = os.path.exists(dest_path)
    timing_existed = staged_timing is not None and os.path.exists(timing_dest)
    audio_swapped = timing_swapped = False
    keep_audio_undo = keep_timing_undo = False
    undo_id = uuid.uuid4().hex
    audio_undo = dest_path.with_name(f"{dest_path.name}.{undo_id}.restore.undo")
    timing_undo = timing_dest.with_name(f"{timing_dest.name}.{undo_id}.restore.undo")
    try:
        if audio_existed:
            _keep_copy(dest_path, audio_undo)
        if timing_existed:
            _keep_copy(timing_dest, timing_undo)
        os.replace(staged_audio, dest_path)
        audio_swapped = True
        if staged_timing is not None:
            os.replace(staged_timing, timing_dest)
            timing_swapped = True
        if not update_chapter(
            chapter_id,
            audio_status="done",
            audio_file_path=dest_path.name,
            audio_generated_at=audio_generated_at,
        ):
            raise RuntimeError(f"Chapter {chapter_id} no longer exists")
    except BaseException:
        if timing_swapped:
            keep_timing_undo = not _put_back(timing_undo, timing_dest, timing_existed)
        if audio_swapped:
            keep_audio_undo = not _put_back(audio_undo, dest_path, audio_existed)
        raise
    finally:
        if not keep_audio_undo:
            audio_undo.unlink(missing_ok=True)
        if not keep_timing_undo:
            timing_undo.unlink(missing_ok=True)
