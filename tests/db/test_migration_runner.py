"""Tests for the versioned, transactional schema-migration runner (#233).

Exercises app.db.migrations.runner in isolation against a throwaway sqlite
file — never against the shared test DB used by other suites.
"""
import sqlite3
import threading

import pytest

from app.db.migrations.runner import (
    Migration,
    MigrationError,
    backup_database,
    ensure_migrations_table,
    get_applied_versions,
    pending_migrations,
    run_migrations,
)


@pytest.fixture
def conn(tmp_path):
    db_path = tmp_path / "runner_test.db"
    connection = sqlite3.connect(db_path)
    connection.row_factory = sqlite3.Row
    yield connection
    connection.close()


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "runner_test.db"


def make_migration(version, name, table_name, should_fail=False):
    def up(c: sqlite3.Connection) -> None:
        if should_fail:
            c.execute(f"CREATE TABLE {table_name} (id INTEGER PRIMARY KEY)")
            raise RuntimeError("simulated failure mid-migration")
        c.execute(f"CREATE TABLE {table_name} (id INTEGER PRIMARY KEY)")

    return Migration(version=version, name=name, up=up)


def table_exists(c: sqlite3.Connection, table_name: str) -> bool:
    row = c.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table_name,)
    ).fetchone()
    return row is not None


class TestPendingMigrations:

    def test_excludes_already_applied(self, conn):
        ensure_migrations_table(conn)
        conn.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, 'a', 0)"
        )
        conn.commit()
        migrations = [make_migration(1, "a", "t_a"), make_migration(2, "b", "t_b")]
        result = pending_migrations(conn, migrations)
        assert [m.version for m in result] == [2]

    def test_sorted_by_version_regardless_of_input_order(self, conn):
        migrations = [make_migration(3, "c", "t_c"), make_migration(1, "a", "t_a")]
        result = pending_migrations(conn, migrations)
        assert [m.version for m in result] == [1, 3]


class TestRunMigrations:
    def test_applies_pending_migrations_in_order(self, conn):
        migrations = [make_migration(2, "b", "t_b"), make_migration(1, "a", "t_a")]
        applied = run_migrations(conn, migrations)
        assert [m.version for m in applied] == [1, 2]
        assert table_exists(conn, "t_a")
        assert table_exists(conn, "t_b")
        applied_versions = get_applied_versions(conn)
        assert applied_versions == {1, 2}


    def test_already_applied_migrations_are_skipped(self, conn):
        run_migrations(conn, [make_migration(1, "a", "t_a")])
        # Re-running with the same migration set (plus a new one) must not
        # re-execute migration 1's `up` (which would raise on CREATE TABLE
        # against an existing table) and must apply only what's new.
        applied = run_migrations(
            conn, [make_migration(1, "a", "t_a"), make_migration(2, "b", "t_b")]
        )
        assert [m.version for m in applied] == [2]


    def test_failed_migration_rolls_back_and_raises(self, conn):
        migrations = [make_migration(1, "bad", "t_bad", should_fail=True)]
        with pytest.raises(MigrationError):
            run_migrations(conn, migrations)
        # The partial DDL from the failed migration must not survive rollback.
        assert not table_exists(conn, "t_bad")
        assert get_applied_versions(conn) == set()

    def test_failure_stops_later_migrations_from_running(self, conn):
        migrations = [
            make_migration(1, "bad", "t_bad", should_fail=True),
            make_migration(2, "later", "t_later"),
        ]
        with pytest.raises(MigrationError):
            run_migrations(conn, migrations)
        assert not table_exists(conn, "t_later")
        assert get_applied_versions(conn) == set()

    def test_migration_before_failure_stays_committed(self, conn):
        migrations = [
            make_migration(1, "good", "t_good"),
            make_migration(2, "bad", "t_bad", should_fail=True),
        ]
        with pytest.raises(MigrationError):
            run_migrations(conn, migrations)
        assert table_exists(conn, "t_good")
        assert get_applied_versions(conn) == {1}

    def test_dry_run_applies_nothing(self, conn):
        migrations = [make_migration(1, "a", "t_a")]
        applied = run_migrations(conn, migrations, dry_run=True)
        assert applied == []
        assert not table_exists(conn, "t_a")
        assert get_applied_versions(conn) == set()

    def test_dry_run_surfaces_a_failing_migration(self, conn):
        migrations = [make_migration(1, "bad", "t_bad", should_fail=True)]
        with pytest.raises(MigrationError):
            run_migrations(conn, migrations, dry_run=True)
        assert not table_exists(conn, "t_bad")


class TestBackupDatabase:
    def test_backs_up_existing_file(self, tmp_path):
        db_path = tmp_path / "real.db"
        source = sqlite3.connect(db_path)
        source.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
        source.commit()
        source.close()
        backup_path = backup_database(db_path)
        assert backup_path is not None
        assert backup_path.exists()
        backup_conn = sqlite3.connect(backup_path)
        try:
            assert table_exists(backup_conn, "t")
        finally:
            backup_conn.close()

    def test_backup_includes_writes_still_only_in_the_wal_sidecar(self, tmp_path):
        """Regression test for #246.

        With ``PRAGMA journal_mode=WAL`` (set on every connection in
        ``app/db/core.py``), a committed write can live in the ``<db>-wal``
        sidecar file until a checkpoint moves it into the main db file. A
        raw ``shutil.copy2`` of just the main file silently produces a
        backup that predates that write — the restore looks fine (the file
        opens) but has quietly rewound past committed data.
        """
        db_path = tmp_path / "real.db"
        writer = sqlite3.connect(db_path)
        writer.execute("PRAGMA journal_mode=WAL")
        writer.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
        writer.commit()
        writer.execute("INSERT INTO t (id) VALUES (1)")
        writer.commit()
        # Do NOT close `writer` before backing up: closing the last
        # connection lets SQLite auto-checkpoint the WAL into the main
        # file, which would mask the bug this test exists to catch.
        try:
            assert (tmp_path / "real.db-wal").exists()

            backup_path = backup_database(db_path)

            backup_conn = sqlite3.connect(backup_path)
            try:
                rows = backup_conn.execute("SELECT id FROM t").fetchall()
            finally:
                backup_conn.close()
            assert rows == [(1,)], (
                "backup_database must consolidate the WAL before copying — "
                f"the committed row is missing from the backup, got {rows!r}"
            )
        finally:
            writer.close()

    def test_failed_backup_leaves_no_partial_file_behind(self, tmp_path):
        """A failed backup must not leave scratch files next to the database.

        An orphaned ``.partial`` isn't only clutter: ``sqlite3`` opens a junk
        file happily and then fails the copy, so a leftover sitting at a path
        a later backup wants makes that later backup fail too.
        """
        db_path = tmp_path / "corrupt.db"
        db_path.write_bytes(b"not a sqlite database" * 20)

        with pytest.raises(sqlite3.DatabaseError):
            backup_database(db_path)

        assert list(tmp_path.glob("*.partial")) == []
        assert list(tmp_path.glob("*.backup-*")) == []

    def test_concurrent_backups_both_succeed_with_a_complete_result(self, tmp_path):
        """Two overlapping migration runs must not fight over one scratch file.

        The timestamped backup name has one-second resolution, so two
        overlapping backups target the same final path. Each needs its own
        `.partial` — sharing one makes a caller fail on a locked database.
        """
        db_path = tmp_path / "concurrent.db"
        source = sqlite3.connect(db_path)
        source.execute("CREATE TABLE t (i INTEGER)")
        source.executemany("INSERT INTO t VALUES (?)", [(i,) for i in range(5)])
        source.commit()
        source.close()

        barrier = threading.Barrier(2)
        results: list = []

        def run_backup():
            barrier.wait()
            try:
                results.append(backup_database(db_path))
            except Exception as exc:  # noqa: BLE001 - recorded and asserted on below
                results.append(exc)

        threads = [threading.Thread(target=run_backup) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        failures = [r for r in results if isinstance(r, BaseException)]
        assert not failures, f"concurrent backups must not fail: {failures!r}"
        assert list(tmp_path.glob("*.partial")) == []
        # The rename is atomic, so whichever writer lands last, the final
        # path must hold a complete backup rather than a half-copied one.
        for backup_path in set(results):
            backup_conn = sqlite3.connect(backup_path)
            try:
                assert backup_conn.execute("SELECT count(*) FROM t").fetchone() == (5,)
            finally:
                backup_conn.close()

    def test_returns_none_when_no_file_exists_yet(self, tmp_path):
        db_path = tmp_path / "does_not_exist.db"
        assert backup_database(db_path) is None

    def test_run_migrations_backs_up_before_first_write(self, tmp_path, conn, db_path):
        # A database with data (an empty one is not backed up; see TestBackupOnlyWhenThereIsData).
        conn.execute("CREATE TABLE existing (id INTEGER)")
        conn.execute("INSERT INTO existing VALUES (1)")
        conn.commit()
        run_migrations(conn, [make_migration(1, "a", "t_a")], db_path=db_path)
        backups = list(tmp_path.glob("runner_test.db.backup-*"))
        assert len(backups) == 1
        # The backup must predate migration 1's own DDL: it must not contain
        # the table that migration 1 creates.
        backup_conn = sqlite3.connect(backups[0])
        try:
            assert not table_exists(backup_conn, "t_a")
        finally:
            backup_conn.close()

    def test_dry_run_does_not_back_up(self, tmp_path, conn, db_path):
        run_migrations(conn, [make_migration(1, "a", "t_a")], db_path=db_path, dry_run=True)
        backups = list(tmp_path.glob("runner_test.db.backup-*"))
        assert backups == []

    def test_no_pending_migrations_does_not_back_up(self, tmp_path, conn, db_path):
        run_migrations(conn, [], db_path=db_path)
        backups = list(tmp_path.glob("runner_test.db.backup-*"))
        assert backups == []


class TestBackupOnlyWhenThereIsData:
    """#343 finding 10: a brand-new install's first migration run made a backup of an empty DB."""

    def test_empty_database_is_not_backed_up(self, tmp_path):
        db_path = tmp_path / "fresh.db"
        conn = sqlite3.connect(db_path)
        try:
            conn.execute("CREATE TABLE speakers (id TEXT)")
            conn.commit()
            run_migrations(conn, [make_migration(1, "first", "t1")], db_path=db_path)
        finally:
            conn.close()
        assert list(tmp_path.glob("*.backup-*")) == []

    def test_database_with_a_row_is_backed_up(self, tmp_path):
        db_path = tmp_path / "used.db"
        conn = sqlite3.connect(db_path)
        try:
            conn.execute("CREATE TABLE speakers (id TEXT)")
            conn.execute("INSERT INTO speakers VALUES ('one')")
            conn.commit()
            run_migrations(conn, [make_migration(1, "first", "t1")], db_path=db_path)
        finally:
            conn.close()
        backups = list(tmp_path.glob("used.db.backup-*"))
        assert len(backups) == 1
        backup = sqlite3.connect(backups[0])
        try:
            assert backup.execute("SELECT id FROM speakers").fetchall() == [("one",)]
        finally:
            backup.close()
