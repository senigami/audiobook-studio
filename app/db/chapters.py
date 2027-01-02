from __future__ import annotations
import hashlib
import logging
import time
import uuid
from typing import List, Dict, Any, Optional

from .core import _db_lock, get_connection
from ..utils.render_trace import trace
from ..utils.pathing import secure_join_flat

# Sub-modules
from .chapters_helpers import (
    SAFE_AUDIO_NAME_RE, 
    SAFE_SEGMENT_PREFIX_RE, 
    SAFE_TEXT_NAME_RE,
    _is_safe_flat_name, 
    _canonical_chapter_id, 
    _detect_audio_flags,
    normalize_line_endings,
)
from .chapters_cleanup import (
    cleanup_chapter_audio_files, 
    move_chapter_artifacts_to_trash
)

logger = logging.getLogger(__name__)


def compute_text_revision(text: Optional[str]) -> str:
    """Revision of a chapter's text: a short hash of the LF-normalized content."""
    normalized = normalize_line_endings(text or "")
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:16]


class ChapterTextConflict(Exception):
    """A text save named a base revision that is no longer the server's text."""

    def __init__(self, chapter_id: str, current_revision: str):
        super().__init__(f"chapter {chapter_id} text changed since the base revision")
        self.chapter_id = chapter_id
        self.current_revision = current_revision

# Shared segment-count subquery shape used by get_chapter_segments_counts(),
# get_chapter(), and list_chapters() so all three stay in sync (same
# `audio_status = 'done'` semantics, same column naming). `{alias}` is the
# chapters-table alias (or `chapters` when there is none) to correlate against.
#
# Only lines the audiobook speaks count, or a chapter holding a stage
# direction could never reach 100%. Unannotated rows are always spoken, so
# SQL counts those; rows with performance_data are added by
# _add_annotated_segment_counts, which asks resolve_rendering per row (the
# spoken/unspoken decision is never re-derived from raw JSON in SQL).
_UNANNOTATED = "(performance_data IS NULL OR performance_data = '')"
_SEGMENT_COUNTS_SQL_TEMPLATE = """
                (SELECT COUNT(*) FROM chapter_segments WHERE chapter_id = {alias}.id AND """ + _UNANNOTATED + """) as total_segments_count,
                (SELECT COUNT(*) FROM chapter_segments WHERE chapter_id = {alias}.id AND audio_status = 'done' AND """ + _UNANNOTATED + """) as done_segments_count,
                (SELECT COUNT(*) FROM chapter_segments WHERE chapter_id = {alias}.id AND audio_status IN ('error', 'failed') AND """ + _UNANNOTATED + """) as failed_segments_count
"""


def _segment_counts_sql(alias: str = "c") -> str:
    return _SEGMENT_COUNTS_SQL_TEMPLATE.format(alias=alias)


def _add_annotated_segment_counts(conn, chapters: List[Dict[str, Any]]) -> None:
    """Add spoken annotated rows to each chapter dict's segment counts, in place."""
    by_id = {chap["id"]: chap for chap in chapters}
    if not by_id:
        return
    from ..domain.chunk_groups import resolves_spoken  # noqa: PLC0415 -- db must not import domain at module load

    placeholders = ",".join("?" * len(by_id))
    cursor = conn.cursor()
    cursor.execute(
        f"""
        SELECT chapter_id, text_content, performance_data, ai_suggested, locked, audio_status
        FROM chapter_segments
        WHERE chapter_id IN ({placeholders}) AND NOT {_UNANNOTATED}
        """,
        list(by_id),
    )
    for row in cursor.fetchall():
        segment = dict(row)
        if not resolves_spoken(segment):
            continue
        chap = by_id[segment["chapter_id"]]
        chap["total_segments_count"] = (chap.get("total_segments_count") or 0) + 1
        if segment["audio_status"] == "done":
            chap["done_segments_count"] = (chap.get("done_segments_count") or 0) + 1
        elif segment["audio_status"] in ("error", "failed"):
            chap["failed_segments_count"] = (chap.get("failed_segments_count") or 0) + 1


def list_chapters_needing_attention() -> List[Dict[str, Any]]:
    """Chapters that still have a failed render or line, newest first.

    A render that failed without marking any line counts while it is the
    chapter's newest finished job.
    """
    latest = """(SELECT q.{col} FROM processing_queue q
                 WHERE q.chapter_id = c.id AND q.status IN ('done', 'failed')
                 ORDER BY q.completed_at DESC, q.rowid DESC LIMIT 1)"""
    failed_lines = """(SELECT COUNT(*) FROM chapter_segments s
                       WHERE s.chapter_id = c.id AND s.audio_status IN ('error', 'failed'))"""
    failed_render = f"""(c.audio_status IN ('error', 'failed')
                   OR (COALESCE(c.audio_status, '') != 'done' AND {latest.format(col="status")} = 'failed'))"""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(f"""
                SELECT c.id, c.project_id, c.title,
                       {failed_render} AS failed_render,
                       COALESCE({latest.format(col="completed_at")}, c.text_last_modified, 0) AS failed_at,
                       {_segment_counts_sql(alias="c")}
                FROM chapters c
                WHERE {failed_lines} > 0 OR {failed_render}
                ORDER BY failed_at DESC
            """)
            chapters = [dict(row) for row in cursor.fetchall()]
            _add_annotated_segment_counts(conn, chapters)
    # A failed line since turned into a stage direction is never spoken, so it
    # is nothing to attend to.
    needing = []
    for chapter in chapters:
        failed_render = chapter.pop("failed_render")
        chapter["failed_lines"] = chapter.get("failed_segments_count") or 0
        if failed_render or chapter["failed_lines"] > 0:
            needing.append(chapter)
    return needing


def create_chapter(project_id: str, title: str, text_content: Optional[str] = None, sort_order: int = 0, predicted_audio_length: float = 0.0, char_count: int = 0, word_count: int = 0) -> str:
    if text_content:
        text_content = normalize_line_endings(text_content)
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            chapter_id = str(uuid.uuid4())
            cursor.execute("""
                INSERT INTO chapters (id, project_id, title, text_content, sort_order, predicted_audio_length, char_count, word_count, text_last_modified)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (chapter_id, project_id, title, text_content, sort_order, predicted_audio_length, char_count, word_count, time.time()))
            if text_content:
                from .segments import sync_chapter_segments
                # A new chapter has no prior segments, so the pending_cleanup payload is always empty.
                sync_chapter_segments(chapter_id, text_content, conn=conn)

            conn.commit()

            # Ensure nested directory exists immediately
            from ..storage.manager import get_storage_manager
            storage = get_storage_manager()
            ctx = storage.get_project_context(project_id)
            nested_dir = ctx.get_chapter_dir(chapter_id)
            nested_dir.mkdir(parents=True, exist_ok=True)
            (nested_dir / "segments").mkdir(exist_ok=True)

            return chapter_id


def get_chapter_segments_counts(chapter_id: str) -> tuple[int, int]:
    """Returns (done_count, total_count) for a chapter."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                f"""
                SELECT chapters.id,
                {_segment_counts_sql(alias="chapters")}
                FROM chapters
                WHERE chapters.id = ?
                """,
                (chapter_id,),
            )
            row = cursor.fetchone()
            if not row:
                return 0, 0
            counts = dict(row)
            _add_annotated_segment_counts(conn, [counts])
            return counts['done_segments_count'], counts['total_segments_count']


def get_chapter(chapter_id: str, project_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Fetches a chapter by id.

    If ``project_id`` is given, the chapter must belong to that project or
    this returns None (same "not found" outcome as a missing id) — used by
    callers that scope a chapter lookup to a specific project.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            # Mirrors list_chapters' segment-count subqueries so single-chapter
            # callers (e.g. the chapter editor loader) don't need to re-fetch
            # the whole project chapter list just to get these counts.
            cursor.execute(
                f"""
                SELECT c.*,
                {_segment_counts_sql(alias="c")}
                FROM chapters c
                WHERE c.id = ?
                """,
                (chapter_id,),
            )
            row = cursor.fetchone()
            if not row:
                return None
            chap = dict(row)
            _add_annotated_segment_counts(conn, [chap])

    if project_id is not None and chap["project_id"] != project_id:
        return None

    # Rule 3: Disk as Source of Truth - Outside Lock
    from ..storage.manager import get_storage_manager
    storage = get_storage_manager()

    path = chap.get("audio_file_path")

    resolved = storage.resolve_chapter_asset_path(
        chap["project_id"], chap["id"], "audio", filename=path
    )
    if not resolved:
        resolved = storage.resolve_chapter_asset_path(chap["project_id"], chap["id"], "audio")

    flags = _detect_audio_flags(chap["id"], path, resolved)
    chap.update(flags)

    if chap["audio_status"] == "done" and not chap["has_wav"]:
        if chap["has_mp3"] or chap["has_m4a"]:
            chap["has_wav"] = True

    chap["text_revision"] = compute_text_revision(chap.get("text_content"))
    return chap


def list_chapters(project_id: str) -> List[Dict[str, Any]]:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                f"""
                SELECT c.*,
                {_segment_counts_sql(alias="c")}
                FROM chapters c
                WHERE project_id = ?
                ORDER BY sort_order ASC
            """,
                (project_id,),
            )
            rows = [dict(row) for row in cursor.fetchall()]
            _add_annotated_segment_counts(conn, rows)

    from ..storage.manager import get_storage_manager
    storage = get_storage_manager()

    for chap in rows:
        path = chap.get("audio_file_path")

        resolved = storage.resolve_chapter_asset_path(
            chap["project_id"], chap["id"], "audio", filename=path
        )
        if not resolved and not path:
            resolved = storage.resolve_chapter_asset_path(
                chap["project_id"], chap["id"], "audio"
            )

        flags = _detect_audio_flags(chap["id"], path, resolved)
        chap.update(flags)

        if chap["audio_status"] == "done" and not chap["has_wav"]:
            if chap["has_mp3"] or chap["has_m4a"]:
                chap["has_wav"] = True

    trace(
        "chapters.list",
        project_id=project_id,
        chapters=[
            {
                "id": chap.get("id"),
                "audio_status": chap.get("audio_status"),
                "audio_file_path": chap.get("audio_file_path"),
                "has_wav": chap.get("has_wav"),
                "has_mp3": chap.get("has_mp3"),
                "done_segments_count": chap.get("done_segments_count"),
                "total_segments_count": chap.get("total_segments_count"),
            }
            for chap in rows
        ],
    )
    return rows


def update_chapter(chapter_id: str, *, base_revision: Optional[str] = None, **updates) -> bool:
    """Update a chapter. With ``base_revision`` and a text update, the write is
    refused (``ChapterTextConflict``) when the stored text no longer matches it;
    the check and the write share one ``_db_lock`` hold, so no save slips between."""
    if not updates: return False
    if updates.get("text_content") is not None:
        updates["text_content"] = normalize_line_endings(updates["text_content"])
    updated = False
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            if base_revision is not None and "text_content" in updates:
                cursor.execute("SELECT text_content FROM chapters WHERE id = ?", (chapter_id,))
                row = cursor.fetchone()
                if row is not None:
                    current = compute_text_revision(row["text_content"])
                    if current != base_revision:
                        raise ChapterTextConflict(chapter_id, current)
            fields = []
            values = []
            is_text_update = "text_content" in updates
            for k, v in updates.items():
                fields.append(f"{k} = ?")
                values.append(v)

            if is_text_update:
                fields.append("text_last_modified = ?")
                values.append(time.time())
                fields.append("audio_status = ?")
                values.append("unprocessed")

            values.append(chapter_id)
            cursor.execute(f"UPDATE chapters SET {', '.join(fields)} WHERE id = ?", values)
            updated = cursor.rowcount > 0
            lost_assignments_count = 0
            pending_cleanup = None
            if updated and is_text_update:
                try:
                    from .segments import sync_chapter_segments
                    sync_result = sync_chapter_segments(chapter_id, updates["text_content"], conn=conn)
                    lost_assignments_count = sync_result.get("lost_assignments_count", 0)
                    pending_cleanup = sync_result.get("pending_cleanup")
                except Exception as e:
                    logger.error(
                        "Failed to sync segments for chapter %s: %s; rolling back chapter text update",
                        chapter_id, e, exc_info=True,
                    )
                    conn.rollback()
                    return False

            conn.commit()
            if pending_cleanup:
                from .segments import run_pending_segment_cleanup
                run_pending_segment_cleanup(pending_cleanup)
            # Task 6 (RC-1 fix): surface the loss count on an ordinary save, not just the
            # explicit resync route's preview. Backward compatible -- both existing
            # callers (api_update_chapter_details, the backup-restore path) discard the
            # return value today, and `bool(result)` on the returned dict is still True.
            if is_text_update:
                # The revision of the text this call wrote, taken inside the lock.
                # The caller's later get_chapter() read can already see another
                # writer's text, and handing that revision to the editor would let
                # its next save overwrite the other write unchecked.
                return {
                    "success": updated,
                    "lost_assignments_count": lost_assignments_count,
                    "text_revision": compute_text_revision(updates["text_content"]),
                }
            return updated


def delete_chapter(chapter_id: str) -> bool:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT project_id, audio_file_path FROM chapters WHERE id = ?", (chapter_id,))
            chapter_row = cursor.fetchone()
            if not chapter_row:
                return False

            project_id = chapter_row["project_id"]
            explicit_files = [chapter_row["audio_file_path"]] if chapter_row["audio_file_path"] else []

            cursor.execute(
                "SELECT id, audio_file_path FROM chapter_segments WHERE chapter_id = ?",
                (chapter_id,),
            )
            segment_rows = cursor.fetchall()
            seg_ids = [row["id"] for row in segment_rows]
            explicit_files.extend(row["audio_file_path"] for row in segment_rows if row["audio_file_path"])

            move_chapter_artifacts_to_trash(project_id, chapter_id, seg_ids, explicit_audio_files=explicit_files)

            cursor.execute("DELETE FROM chapter_notes WHERE chapter_id = ?", (chapter_id,))
            cursor.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (chapter_id,))
            cursor.execute("DELETE FROM processing_queue WHERE chapter_id = ?", (chapter_id,))
            cursor.execute("DELETE FROM chapters WHERE id = ?", (chapter_id,))
            conn.commit()
            return cursor.rowcount > 0


def reorder_chapters(chapter_ids: List[str]):
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            for idx, cid in enumerate(chapter_ids):
                cursor.execute("UPDATE chapters SET sort_order = ? WHERE id = ?", (idx, cid))
            conn.commit()


def reset_chapter_audio(chapter_id: str):
    """Resets the audio generation status of a chapter and all its segments to unprocessed."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()

            # 1. Get project info to find paths
            cursor.execute("SELECT project_id, audio_file_path FROM chapters WHERE id = ?", (chapter_id,))
            row = cursor.fetchone()
            if not row: return False
            project_id = row['project_id']

            cursor.execute("SELECT id FROM chapter_segments WHERE chapter_id = ?", (chapter_id,))
            seg_rows = cursor.fetchall()
            seg_ids = [s_row["id"] for s_row in seg_rows]
            cursor.execute(
                "SELECT audio_file_path FROM chapter_segments WHERE chapter_id = ? AND audio_file_path IS NOT NULL",
                (chapter_id,),
            )
            explicit_files = [row["audio_file_path"] for row in cursor.fetchall() if row["audio_file_path"]]
            if row["audio_file_path"]:
                explicit_files.append(row["audio_file_path"])

            # 2. Cleanup physical files if they exist
            cleanup_chapter_audio_files(project_id, chapter_id, seg_ids, explicit_files=explicit_files)

            # 3. Reset database fields for chapter
            cursor.execute("""
                UPDATE chapters
                SET audio_status = 'unprocessed',
                    audio_file_path = NULL,
                    audio_generated_at = NULL,
                    audio_length_seconds = NULL
                WHERE id = ?
            """, (chapter_id,))

            # 4. Reset database fields for segments
            cursor.execute("""
                UPDATE chapter_segments
                SET audio_status = 'unprocessed',
                    audio_file_path = NULL,
                    audio_generated_at = NULL
                WHERE chapter_id = ?
            """, (chapter_id,))

            # 5. Remove from processing_queue if it's there
            cursor.execute("DELETE FROM processing_queue WHERE chapter_id = ?", (chapter_id,))

            conn.commit()
            return True
