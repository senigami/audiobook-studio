"""Migration version 5: processing_queue_kind (#337).

A queue row records what its job does in ``kind``, apart from the engine that
runs it. Before this the kind was read back out of ``engine`` on every read.

Purely additive: ``engine`` and every other stored value stay as they were.
Existing rows get the kind the queue already showed for them. A no-op where
the column already exists (every fresh database, whose ``init_db`` table has it).

The mapping is a frozen copy on purpose: a shipped migration must not change
when ``app.db.job_kind`` does.
"""
from __future__ import annotations

import sqlite3


def migrate_005_queue_kind(conn: sqlite3.Connection) -> None:
    existing = {row[1] for row in conn.execute("PRAGMA table_info(processing_queue)")}
    if "kind" in existing:
        return
    conn.execute("ALTER TABLE processing_queue ADD COLUMN kind TEXT")
    if "engine" not in existing:
        conn.execute("UPDATE processing_queue SET kind = 'synthesis'")
        return
    conn.execute(
        """
        UPDATE processing_queue
        SET kind = CASE LOWER(COALESCE(engine, ''))
            WHEN 'audiobook' THEN 'assembly'
            WHEN 'voice_build' THEN 'voice_build'
            WHEN 'sample_build' THEN 'voice_build'
            WHEN 'voice_test' THEN 'voice_test'
            WHEN 'sample_test' THEN 'voice_test'
            WHEN 'voice_ab_test' THEN 'voice_ab_test'
            WHEN 'api_synthesis' THEN 'api_synthesis'
            WHEN 'mixed' THEN 'mixed'
            ELSE 'synthesis'
        END
        """
    )
