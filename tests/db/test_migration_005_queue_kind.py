"""Tests for migration version 5: processing_queue_kind (#337).

Built against a real pre-migration table and run through the real registry.
"""
import sqlite3

import pytest

from app.db.core import init_db
from app.db.job_kind import resolve_job_kind
from app.db.migrations.registry import MIGRATIONS
from app.db.migrations.runner import get_applied_versions, run_migrations
from app.db.queue import add_to_queue, get_queue, upsert_queue_row

EXPECTED = {
    "xtts": "synthesis",
    "mixed": "mixed",
    "audiobook": "assembly",
    "voice_build": "voice_build",
    "sample_build": "voice_build",
    "voice_test": "voice_test",
    "sample_test": "voice_test",
    "voice_ab_test": "voice_ab_test",
    "api_synthesis": "api_synthesis",
    None: "synthesis",
}


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test_queue_kind.db"
    monkeypatch.setenv("DB_PATH", str(path))
    init_db()
    return path


def _connect(db_path):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def _columns(conn):
    return {r[1] for r in conn.execute("PRAGMA table_info(processing_queue)")}


def _make_version_4_queue(conn):
    conn.execute("DROP TABLE processing_queue")
    conn.execute(
        "CREATE TABLE processing_queue (id TEXT PRIMARY KEY, project_id TEXT, chapter_id TEXT, "
        "segment_ids TEXT, split_part INTEGER DEFAULT 0, status TEXT DEFAULT 'queued', created_at REAL, "
        "started_at REAL, completed_at REAL, error TEXT, custom_title TEXT, engine TEXT, "
        "force_rerender INTEGER NOT NULL DEFAULT 0)"
    )
    for engine in EXPECTED:
        conn.execute(
            "INSERT INTO processing_queue (id, status, custom_title, engine, force_rerender) "
            "VALUES (?, 'done', 'Title', ?, 1)",
            (f"row-{engine}", engine),
        )
    conn.commit()


def test_registry_declares_version_5():
    assert {m.version: m.name for m in MIGRATIONS}[5] == "processing_queue_kind"


def test_existing_rows_get_the_kind_the_queue_showed_and_keep_everything_else(db_path):
    conn = _connect(db_path)
    _make_version_4_queue(conn)
    before = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM processing_queue")}

    run_migrations(conn, MIGRATIONS, db_path=db_path)

    after = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM processing_queue")}
    assert {rid: row.pop("kind") for rid, row in after.items()} == {
        f"row-{engine}": kind for engine, kind in EXPECTED.items()
    }
    assert after == before
    assert all(resolve_job_kind(engine=engine) == kind for engine, kind in EXPECTED.items())
    assert 5 in get_applied_versions(conn)
    conn.close()


def test_fresh_database_already_has_the_column_and_is_left_untouched(db_path):
    conn = _connect(db_path)
    assert "kind" in _columns(conn)
    before = conn.execute("SELECT sql FROM sqlite_master WHERE name='processing_queue'").fetchone()[0]
    run_migrations(conn, MIGRATIONS, db_path=db_path)
    assert conn.execute("SELECT sql FROM sqlite_master WHERE name='processing_queue'").fetchone()[0] == before
    conn.close()


def test_v1_queue_without_an_engine_column_upgrades(db_path):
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
    assert conn.execute("SELECT kind FROM processing_queue WHERE id = 'old'").fetchone()[0] == "synthesis"
    conn.close()


def _stored(db_path, job_id):
    conn = _connect(db_path)
    try:
        return tuple(conn.execute("SELECT engine, kind FROM processing_queue WHERE id = ?", (job_id,)).fetchone())
    finally:
        conn.close()


def test_new_rows_store_their_kind(db_path):
    upsert_queue_row("k-explicit", engine="xtts", kind="voice_test")
    upsert_queue_row("k-derived", engine="mixed")
    assert _stored(db_path, "k-explicit") == ("xtts", "voice_test")
    assert _stored(db_path, "k-derived") == ("mixed", "mixed")
    # An update that names neither keeps what the row records.
    upsert_queue_row("k-explicit", custom_title="Later title")
    assert _stored(db_path, "k-explicit") == ("xtts", "voice_test")
    # Naming only the engine never downgrades a kind that was given.
    upsert_queue_row("k-explicit", engine="xtts")
    assert _stored(db_path, "k-explicit") == ("xtts", "voice_test")
    upsert_queue_row("k-derived", engine="xtts", kind="synthesis")
    assert _stored(db_path, "k-derived") == ("xtts", "synthesis")
    kinds = {r["id"]: r["kind"] for r in get_queue()}
    assert kinds["k-explicit"] == "voice_test", "the stored kind wins over the engine"


def test_a_row_waiting_for_its_job_reads_as_synthesis_then_takes_the_job_kind(db_path):
    assert add_to_queue("p1", "c1", queue_id="k-early") == "k-early"
    assert {r["id"]: r["kind"] for r in get_queue()}["k-early"] == "synthesis"
    upsert_queue_row("k-early", engine="mixed")
    assert {r["id"]: r["kind"] for r in get_queue()}["k-early"] == "mixed"
