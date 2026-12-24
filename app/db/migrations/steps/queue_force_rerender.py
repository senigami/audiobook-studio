"""Migration version 4: processing_queue_force_rerender (#515).

A queue row records whether its job was a forced re-render, so the cancelled
row's "Stopped at N of M" count can leave out lines still done from an earlier
render. Before this the flag lived only in the job state, which keeps the
newest 50 finished jobs, so older rows lost it.

Purely additive. Every existing row reads ``0`` (not forced): a row from
before this version has no record of the flag, and counting every done line
is what it showed before. A no-op where the column already exists (every
fresh database, whose ``init_db`` table has it).
"""
from __future__ import annotations

import sqlite3


def migrate_004_queue_force_rerender(conn: sqlite3.Connection) -> None:
    existing = {row[1] for row in conn.execute("PRAGMA table_info(processing_queue)")}
    if "force_rerender" in existing:
        return
    conn.execute(
        "ALTER TABLE processing_queue ADD COLUMN force_rerender INTEGER NOT NULL DEFAULT 0"
    )
