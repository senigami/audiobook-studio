"""Tests for migration version 4: processing_queue_force_rerender (#515).

The queue row records whether its job was a forced re-render, so the
cancelled row's stop count no longer depends on the job state (which keeps
only the newest finished jobs). Built against a real pre-migration table,
run through the real registry.
"""
import sqlite3

import pytest

from app.db.core import init_db
from app.db.migrations.registry import MIGRATIONS
from app.db.migrations.runner import get_applied_versions, run_migrations


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test_queue_force_rerender.db"
    monkeypatch.setenv("DB_PATH", str(path))
    init_db()
    return path


def _connect(db_path):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def _columns(conn):
    return {r[1]: r for r in conn.execute("PRAGMA table_info(processing_queue)")}


def _make_pre_migration_queue(conn):
    """processing_queue as every database before version 4 has it, with rows."""
    conn.execute("DROP TABLE processing_queue")
    conn.execute(
        """
        CREATE TABLE processing_queue (
            id TEXT PRIMARY KEY,
            project_id TEXT,
            chapter_id TEXT,
            segment_ids TEXT,
            split_part INTEGER DEFAULT 0,
            status TEXT DEFAULT 'queued',
            created_at REAL,
            started_at REAL,
            completed_at REAL,
            error TEXT,
            custom_title TEXT,
            engine TEXT
        )
        """
    )
    conn.execute(
        "INSERT INTO processing_queue (id, project_id, chapter_id, status, started_at) "
        "VALUES ('q1', 'p1', 'c1', 'cancelled', 50.0)"
    )
    conn.execute("INSERT INTO processing_queue (id, status) VALUES ('q2', 'done')")
    conn.commit()


def test_registry_declares_version_4():
    versions = {m.version: m.name for m in MIGRATIONS}
    assert versions[4] == "processing_queue_force_rerender"


def test_existing_rows_read_as_not_forced(db_path):
    """R1: before version 4 the queue had no column for it at all."""
    conn = _connect(db_path)
    _make_pre_migration_queue(conn)
    assert "force_rerender" not in _columns(conn)

    run_migrations(conn, MIGRATIONS, db_path=db_path)

    column = _columns(conn)["force_rerender"]
    assert column[3] == 1  # NOT NULL
    rows = [tuple(r) for r in conn.execute("SELECT id, force_rerender FROM processing_queue ORDER BY id")]
    assert rows == [("q1", 0), ("q2", 0)]
    assert 4 in get_applied_versions(conn)
    # A later insert that names no value gets the default too.
    conn.execute("INSERT INTO processing_queue (id) VALUES ('q3')")
    assert conn.execute("SELECT force_rerender FROM processing_queue WHERE id = 'q3'").fetchone()[0] == 0
    conn.close()


def test_fresh_database_already_has_the_column_and_is_left_untouched(db_path):
    conn = _connect(db_path)
    assert "force_rerender" in _columns(conn)
    before = conn.execute("SELECT sql FROM sqlite_master WHERE name='processing_queue'").fetchone()[0]

    run_migrations(conn, MIGRATIONS, db_path=db_path)

    after = conn.execute("SELECT sql FROM sqlite_master WHERE name='processing_queue'").fetchone()[0]
    assert after == before
    assert 4 in get_applied_versions(conn)
    conn.close()


def test_legacy_not_null_queue_gets_the_column_after_its_rebuild(db_path):
    """Version 3 rebuilds a legacy table without the column; version 4 runs after it."""
    conn = _connect(db_path)
    conn.execute("DROP TABLE processing_queue")
    conn.execute(
        "CREATE TABLE processing_queue (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, "
        "chapter_id TEXT NOT NULL, split_part INTEGER DEFAULT 0, status TEXT DEFAULT 'queued', "
        "created_at REAL, started_at REAL, completed_at REAL, error TEXT)"
    )
    conn.execute("INSERT INTO processing_queue (id, project_id, chapter_id) VALUES ('old', 'p', 'c')")
    conn.commit()

    run_migrations(conn, MIGRATIONS, db_path=db_path)

    assert _columns(conn)["project_id"][3] == 0
    assert conn.execute("SELECT force_rerender FROM processing_queue WHERE id = 'old'").fetchone()[0] == 0
    conn.close()
