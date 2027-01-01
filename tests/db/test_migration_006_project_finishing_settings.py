"""Migration version 6: projects_finishing_settings, run through the real registry."""
import sqlite3

import pytest

from app.db.core import init_db
from app.db.migrations.registry import MIGRATIONS
from app.db.migrations.runner import run_migrations


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test_finishing.db"
    monkeypatch.setenv("DB_PATH", str(path))
    init_db()
    return path


def _columns(conn):
    return {r[1] for r in conn.execute("PRAGMA table_info(projects)")}


def test_registry_declares_version_6():
    assert {m.version: m.name for m in MIGRATIONS}[6] == "projects_finishing_settings"


def test_a_fresh_database_already_has_the_column(db_path):
    conn = sqlite3.connect(db_path)
    assert "finishing_settings" in _columns(conn)
    conn.close()


def test_an_older_projects_table_gains_a_null_column_and_keeps_its_rows(db_path):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("DROP TABLE projects")
    conn.execute(
        "CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, series TEXT, series_position INTEGER, "
        "author TEXT, speaker_profile_name TEXT, cover_image_path TEXT, description TEXT, created_at REAL, updated_at REAL)"
    )
    conn.execute("INSERT INTO projects (id, name, author) VALUES ('p1', 'Old Book', 'Ann')")
    conn.commit()

    run_migrations(conn, MIGRATIONS, db_path=db_path)
    run_migrations(conn, MIGRATIONS, db_path=db_path)

    assert "finishing_settings" in _columns(conn)
    rows = [tuple(r) for r in conn.execute("SELECT name, author, finishing_settings FROM projects")]
    assert rows == [("Old Book", "Ann", None)]
    conn.close()
