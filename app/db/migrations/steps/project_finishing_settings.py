"""Migration version 6: projects_finishing_settings.

A book keeps its audio finishing and export choices (export preset, silence
trim, loudness normalization) as versioned JSON in one column.

Purely additive and nullable. Every existing row reads NULL, which means the
defaults: the book assembles exactly as it did before. A no-op where the
column already exists (every fresh database, whose ``init_db`` table has it).
"""
from __future__ import annotations

import sqlite3


def migrate_006_project_finishing_settings(conn: sqlite3.Connection) -> None:
    existing = {row[1] for row in conn.execute("PRAGMA table_info(projects)")}
    if "finishing_settings" in existing:
        return
    conn.execute("ALTER TABLE projects ADD COLUMN finishing_settings TEXT")
