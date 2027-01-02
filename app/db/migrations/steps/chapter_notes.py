"""Migration version 6: chapter_notes (#450).

Listening notes are kept per chapter, each with the line it was made on and
the time in the audio. Purely additive: a new table, nothing else is read or
changed. A no-op where the table already exists (every fresh database, whose
``init_db`` creates it).
"""
from __future__ import annotations

import sqlite3

CHAPTER_NOTES_TABLE_SQL = """
    CREATE TABLE IF NOT EXISTS chapter_notes (
        id TEXT PRIMARY KEY,
        chapter_id TEXT NOT NULL,
        segment_id TEXT,
        position_seconds REAL,
        text TEXT NOT NULL,
        created_at REAL,
        rerender_job_id TEXT,
        rerender_requested_at REAL
    )
"""
CHAPTER_NOTES_INDEX_SQL = """
    CREATE INDEX IF NOT EXISTS idx_chapter_notes_chapter_id
    ON chapter_notes (chapter_id)
"""


def migrate_006_chapter_notes(conn: sqlite3.Connection) -> None:
    conn.execute(CHAPTER_NOTES_TABLE_SQL)
    conn.execute(CHAPTER_NOTES_INDEX_SQL)
