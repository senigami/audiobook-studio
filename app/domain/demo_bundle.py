import argparse
import shutil
import sqlite3
import zipfile
from pathlib import Path


DATABASE_NAME = "audiobook_studio.db"
ALLOWED_TOP_LEVEL = {"audiobook_studio.db", "projects", "voices"}


def _has_meaningful_entries(path: Path) -> bool:
    if not path.exists():
        return False
    if path.is_file():
        return path.stat().st_size > 0
    for child in path.iterdir():
        if child.name.startswith("."):
            continue
        return True
    return False


def _database_has_applied_migrations(database_path: Path) -> bool:
    """True when the database records at least one applied schema migration.

    A database the app has started against carries rows in ``schema_migrations``,
    along with the user's settings, engines and queue history. A file that is
    missing or empty is a first run. With no such table, the database still counts
    as present when any table holds a row (an older install that predates the
    migration runner).
    A file SQLite cannot read counts as present: replacing it would destroy
    whatever it holds, so the restore leaves it alone.
    """
    if not database_path.is_file() or database_path.stat().st_size == 0:
        return False
    try:
        conn = sqlite3.connect(f"{database_path.resolve().as_uri()}?mode=ro", uri=True)
    except sqlite3.Error:
        return True
    try:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'"
        ).fetchone()
        if not has_table:
            return _database_holds_rows(conn)
        return conn.execute("SELECT 1 FROM schema_migrations LIMIT 1").fetchone() is not None
    except sqlite3.Error:
        return True
    finally:
        conn.close()


def _database_holds_rows(conn: sqlite3.Connection) -> bool:
    # Same check as the migration runner's database_holds_rows, written out here
    # because this module runs under the bare launcher Python without app.db.
    tables = conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).fetchall()
    for (name,) in tables:
        quoted = name.replace('"', '""')
        if conn.execute(f'SELECT 1 FROM "{quoted}" LIMIT 1').fetchone() is not None:
            return True
    return False


def demo_restore_needed(base_dir: Path) -> bool:
    """True only on a true first run (#638).

    The library folders must be empty and the database must hold no applied
    migrations. Empty folders alone are not enough: a user who deleted every
    book and voice still has settings in the database, and the restore writes
    over it.
    """
    projects_dir = base_dir / "projects"
    voices_dir = base_dir / "voices"
    return (
        not _has_meaningful_entries(projects_dir)
        and not _has_meaningful_entries(voices_dir)
        and not _database_has_applied_migrations(base_dir / DATABASE_NAME)
    )


def _safe_extract_path(base_dir: Path, member_name: str) -> Path:
    cleaned = member_name.strip("/")
    if not cleaned:
        raise ValueError("Empty archive member")

    top_level = cleaned.split("/", 1)[0]
    if top_level not in ALLOWED_TOP_LEVEL:
        raise ValueError(f"Unsupported demo bundle entry: {member_name}")

    destination = (base_dir / cleaned).resolve()
    resolved_base = base_dir.resolve()
    if destination != resolved_base and resolved_base not in destination.parents:
        raise ValueError(f"Unsafe archive member path: {member_name}")

    return destination

# SQLite files that belong to whatever database sat at DATABASE_NAME before.
# Left beside a restored database, SQLite would replay them into it.
DATABASE_SIDECAR_SUFFIXES = ("-wal", "-shm", "-journal")


def _remove_stale_database_sidecars(database_path: Path) -> None:
    for suffix in DATABASE_SIDECAR_SUFFIXES:
        sidecar = database_path.with_name(database_path.name + suffix)
        if sidecar.is_file() or sidecar.is_symlink():
            sidecar.unlink()


def restore_demo_bundle(base_dir: Path, zip_path: Path) -> list[Path]:
    extracted: list[Path] = []
    with zipfile.ZipFile(zip_path) as archive:
        members = [member for member in archive.infolist() if not member.is_dir()]
        # Check every entry before writing anything, so a bad bundle leaves the folder as it was.
        destinations = [(member, _safe_extract_path(base_dir, member.filename)) for member in members]
        for member, destination in destinations:
            if member.filename.strip("/") == DATABASE_NAME:
                _remove_stale_database_sidecars(destination)
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as src, destination.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            extracted.append(destination)
    return extracted


def main() -> int:
    parser = argparse.ArgumentParser(description="Audiobook Studio demo bundle helper")
    subparsers = parser.add_subparsers(dest="command", required=True)

    status_parser = subparsers.add_parser("status")
    status_parser.add_argument("--base-dir", required=True)

    restore_parser = subparsers.add_parser("restore")
    restore_parser.add_argument("--base-dir", required=True)
    restore_parser.add_argument("--zip", required=True)

    args = parser.parse_args()
    base_dir = Path(args.base_dir).resolve()

    if args.command == "status":
        if demo_restore_needed(base_dir):
            print("restore-needed")
            return 0
        print("library-present")
        return 1

    zip_path = Path(args.zip).resolve()
    restored = restore_demo_bundle(base_dir, zip_path)
    print(f"restored {len(restored)} file(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
