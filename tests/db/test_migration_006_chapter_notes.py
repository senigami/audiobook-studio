"""Tests for migration version 6: chapter_notes (#450), run through the real registry."""
import sqlite3

import pytest

from app.db.core import init_db
from app.db.migrations.registry import MIGRATIONS
from app.db.migrations.runner import get_applied_versions, run_migrations

COLUMNS = {
    "id", "chapter_id", "segment_id", "position_seconds", "text",
    "created_at", "rerender_job_id", "rerender_requested_at",
}


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test_chapter_notes_migration.db"
    monkeypatch.setenv("DB_PATH", str(path))
    init_db()
    return path


def _connect(db_path):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def _columns(conn):
    return {r[1] for r in conn.execute("PRAGMA table_info(chapter_notes)")}


def test_registry_declares_version_6():
    assert {m.version: m.name for m in MIGRATIONS}[6] == "chapter_notes"


def test_a_database_from_before_notes_gains_the_table_and_loses_nothing(db_path):
    conn = _connect(db_path)
    conn.execute("DROP TABLE chapter_notes")
    conn.execute("INSERT INTO projects (id, name) VALUES ('p', 'Book')")
    conn.commit()
    before = [tuple(r) for r in conn.execute("SELECT * FROM projects")]

    run_migrations(conn, MIGRATIONS, db_path=db_path)

    assert _columns(conn) == COLUMNS
    assert [tuple(r) for r in conn.execute("SELECT * FROM projects")] == before
    assert 6 in get_applied_versions(conn)
    conn.close()


def test_a_fresh_database_already_has_the_table_and_keeps_its_notes(db_path):
    conn = _connect(db_path)
    assert _columns(conn) == COLUMNS
    conn.execute("INSERT INTO chapter_notes (id, chapter_id, text) VALUES ('n', 'c', 'Keep me')")
    conn.commit()

    run_migrations(conn, MIGRATIONS, db_path=db_path)

    assert [r["text"] for r in conn.execute("SELECT text FROM chapter_notes")] == ["Keep me"]
    conn.close()
