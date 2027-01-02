"""Listening notes: what a listener wrote about a line while hearing a chapter.

A note belongs to one chapter and names the line it was made on and, when the
chapter audio was playing, the time in it. All SQL is parameterized.
"""

from __future__ import annotations

import time
import uuid
from typing import Any

from .core import _db_lock, get_connection

NOTES_VERSION = 1
MAX_NOTE_CHARS = 2000


def _chapter_exists(cursor, chapter_id: str) -> bool:
    cursor.execute("SELECT 1 FROM chapters WHERE id = ?", (chapter_id,))
    return cursor.fetchone() is not None


def _line_in_chapter(cursor, chapter_id: str, segment_id: str | None) -> bool:
    if not segment_id:
        return False
    cursor.execute("SELECT 1 FROM chapter_segments WHERE id = ? AND chapter_id = ?", (segment_id, chapter_id))
    return cursor.fetchone() is not None


def chapter_exists(chapter_id: str) -> bool:
    with _db_lock:
        with get_connection() as conn:
            return _chapter_exists(conn.cursor(), chapter_id)


def list_chapter_notes(chapter_id: str) -> list[dict[str, Any]]:
    """The chapter's notes in reading order: by line, then by when they were made."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT n.* FROM chapter_notes n
                LEFT JOIN chapter_segments s ON s.id = n.segment_id
                WHERE n.chapter_id = ?
                ORDER BY s.segment_order IS NULL, s.segment_order, n.created_at, n.rowid
                """,
                (chapter_id,),
            )
            return [dict(row) for row in cursor.fetchall()]


def get_chapter_note(chapter_id: str, note_id: str) -> dict[str, Any] | None:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM chapter_notes WHERE id = ? AND chapter_id = ?", (note_id, chapter_id))
            row = cursor.fetchone()
            return dict(row) if row else None


def add_chapter_note(
    chapter_id: str, segment_id: str, text: str, position_seconds: float | None
) -> dict[str, Any] | None:
    """Keep a note on a line of the chapter. None when the line is not in it."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            if not _line_in_chapter(cursor, chapter_id, segment_id):
                return None
            note = {
                "id": uuid.uuid4().hex,
                "chapter_id": chapter_id,
                "segment_id": segment_id,
                "position_seconds": position_seconds,
                "text": text,
                "created_at": time.time(),
                "rerender_job_id": None,
                "rerender_requested_at": None,
            }
            cursor.execute(
                "INSERT INTO chapter_notes (id, chapter_id, segment_id, position_seconds, text, created_at) "
                "VALUES (:id, :chapter_id, :segment_id, :position_seconds, :text, :created_at)",
                note,
            )
            conn.commit()
            return note


def delete_chapter_note(chapter_id: str, note_id: str) -> bool:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM chapter_notes WHERE id = ? AND chapter_id = ?", (note_id, chapter_id))
            conn.commit()
            return cursor.rowcount > 0


def move_notes_to_line(conn, from_segment_id: str, to_segment_id: str) -> None:
    """Notes follow their words when a line is joined into another. The caller commits."""
    if conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'chapter_notes'").fetchone():
        conn.execute("UPDATE chapter_notes SET segment_id = ? WHERE segment_id = ?", (to_segment_id, from_segment_id))


def note_line_still_in_chapter(chapter_id: str, note: dict[str, Any]) -> bool:
    with _db_lock:
        with get_connection() as conn:
            return _line_in_chapter(conn.cursor(), chapter_id, note.get("segment_id"))


def mark_note_rerender(chapter_id: str, note_id: str, job_id: str) -> dict[str, Any] | None:
    """Record the job that renders the note's line again."""
    with _db_lock:
        with get_connection() as conn:
            conn.execute(
                "UPDATE chapter_notes SET rerender_job_id = ?, rerender_requested_at = ? "
                "WHERE id = ? AND chapter_id = ?",
                (job_id, time.time(), note_id, chapter_id),
            )
            conn.commit()
    return get_chapter_note(chapter_id, note_id)
