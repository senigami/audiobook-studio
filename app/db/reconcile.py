import os
import logging
from .core import _db_lock, get_connection
from ..utils.subprocess_utils import probe_audio_duration

logger = logging.getLogger(__name__)

def chapter_audio_is_stale(text_last_modified, audio_generated_at) -> bool:
    """Whether a chapter's text or lines changed after its audio was rendered.

    The same test the page uses for the stale badge (StatusOrb). A chapter
    with no render time has no rendered audio to be stale.
    """
    return bool(text_last_modified and audio_generated_at and text_last_modified > audio_generated_at)


# The write guard for a reconcile planned with the database lock released: every
# value the plan was made from must still hold. Text time and render time are
# included, so a text edit during the scan (status stays 'unprocessed') or a
# render that finished in between (status back to 'done') is left alone (#528).
_UNCHANGED_SINCE_READ = (
    " AND audio_status = ? AND audio_file_path IS ?"
    " AND text_last_modified IS ? AND audio_generated_at IS ?"
)


def reconcile_project_audio(project_id: str):
    """
    Scans the project's audio directories and updates the database if audio files exist
    but the chapter status is not 'done'.

    The file lookups and any ffprobe run with the database lock released
    (#530): a chapter list for a long book must not hold every other database
    call behind disk work. Each write re-checks the values it was planned
    from, so a chapter that changed in between is left for the next pass.
    """
    from ..storage.manager import get_storage_manager
    storage = get_storage_manager()

    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT id, audio_status, audio_length_seconds, audio_file_path,
                       text_last_modified, audio_generated_at
                FROM chapters WHERE project_id = ?
                """,
                (project_id,),
            )
            chapters = cursor.fetchall()

    planned = []
    for cid, status, length, current_path, text_modified, audio_generated in chapters:
        if status not in ("done", "unprocessed"):
            continue  # Never reconcile while a job is active or failed
        if status == "unprocessed" and chapter_audio_is_stale(text_modified, audio_generated):
            # The chapter changed after its audio was rendered. The old
            # file is kept, but it is not current: finding it on disk
            # must not flip the chapter back to done (#528).
            continue

        # 1. Resolve the current asset
        resolved = storage.resolve_chapter_asset_path(
            project_id, cid, "audio", filename=current_path
        )
        if not resolved and not current_path:
            # Try default names
            resolved = storage.resolve_chapter_asset_path(project_id, cid, "audio")

        if not resolved:
            if status == "done":
                planned.append((
                    "UPDATE chapters SET audio_status = 'unprocessed', audio_file_path = NULL, audio_length_seconds = NULL"
                    " WHERE id = ?" + _UNCHANGED_SINCE_READ,
                    (cid, status, current_path, text_modified, audio_generated),
                ))
            continue

        best_file = resolved.name
        if status != "done" or current_path != best_file:
            duration = length or 0.0
            if duration == 0.0 or current_path != best_file:
                try:
                    duration = probe_audio_duration(resolved)
                except Exception:
                    logger.debug(
                        "Failed to probe audio duration for %s",
                        resolved,
                        exc_info=True,
                    )

            planned.append((
                "UPDATE chapters SET audio_status = 'done', audio_file_path = ?, audio_length_seconds = ?"
                " WHERE id = ?" + _UNCHANGED_SINCE_READ,
                (best_file, duration, cid, status, current_path, text_modified, audio_generated),
            ))

    if not planned:
        return
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            for statement, params in planned:
                cursor.execute(statement, params)
            conn.commit()


def reconcile_all_chapter_statuses(active_chapter_ids: set[str]):
    """
    Resets any chapters marked as 'processing' to 'unprocessed' if their ID
    is not in the provided active set. This clears 'stuck' indicators.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            # 1. First, any chapter that is 'processing' but not in our active set
            if active_chapter_ids:
                placeholders = ','.join(['?'] * len(active_chapter_ids))
                params = list(active_chapter_ids)
                cursor.execute(f"UPDATE chapters SET audio_status = 'unprocessed' WHERE audio_status = 'processing' AND id NOT IN ({placeholders})", params)
            else:
                cursor.execute("UPDATE chapters SET audio_status = 'unprocessed' WHERE audio_status = 'processing'")

            # 2. Also ensure that if they are 'done', they actually have a file_path
            cursor.execute("UPDATE chapters SET audio_status = 'unprocessed' WHERE audio_status = 'done' AND (audio_file_path IS NULL OR audio_file_path = '')")

            conn.commit()
