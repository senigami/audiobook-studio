import re
import sqlite3
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from app.domain.demo_bundle import demo_restore_needed, restore_demo_bundle

REPO_ROOT = Path(__file__).resolve().parents[2]


def _make_database(path: Path, *, migrations: int, settings: bool = False) -> None:
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at REAL NOT NULL)")
    for version in range(1, migrations + 1):
        conn.execute("INSERT INTO schema_migrations VALUES (?, ?, 0)", (version, f"m{version}"))
    if settings:
        conn.execute("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)")
        conn.execute("INSERT INTO settings VALUES ('default_engine', 'xtts')")
    conn.commit()
    conn.close()


def test_demo_restore_needed_on_a_true_first_run(tmp_path):
    assert demo_restore_needed(tmp_path)

    (tmp_path / "audiobook_studio.db").write_bytes(b"")
    assert demo_restore_needed(tmp_path)

    # The database init_db makes on a fresh install: tables, no applied migrations.
    (tmp_path / "audiobook_studio.db").unlink()
    _make_database(tmp_path / "audiobook_studio.db", migrations=0)
    assert demo_restore_needed(tmp_path)

    (tmp_path / "projects").mkdir()
    assert demo_restore_needed(tmp_path)


def test_demo_restore_not_needed_when_the_library_has_content(tmp_path):
    (tmp_path / "projects").mkdir()
    (tmp_path / "projects" / "example").mkdir()
    assert not demo_restore_needed(tmp_path)


def test_demo_restore_keeps_a_database_with_settings_when_the_library_is_empty(tmp_path):
    # #638: every book and voice deleted, settings and engines kept. The database
    # is the user's, and the empty folders must not send the demo over it.
    _make_database(tmp_path / "audiobook_studio.db", migrations=3, settings=True)
    (tmp_path / "projects").mkdir()
    (tmp_path / "voices").mkdir()

    assert not demo_restore_needed(tmp_path)


def test_demo_restore_keeps_a_legacy_database_with_rows_and_no_migrations_table(tmp_path):
    db = tmp_path / "audiobook_studio.db"
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE projects (id TEXT)")
    conn.execute("INSERT INTO projects VALUES ('p1')")
    conn.commit()
    conn.close()
    (tmp_path / "projects").mkdir()
    (tmp_path / "voices").mkdir()

    assert not demo_restore_needed(tmp_path)


def test_demo_restore_runs_for_a_database_with_empty_tables_and_no_migrations_table(tmp_path):
    db = tmp_path / "audiobook_studio.db"
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE projects (id TEXT)")
    conn.commit()
    conn.close()

    assert demo_restore_needed(tmp_path)


def test_demo_restore_keeps_a_database_sqlite_cannot_read(tmp_path):
    (tmp_path / "audiobook_studio.db").write_bytes(b"not a sqlite file, but not ours to overwrite")

    assert not demo_restore_needed(tmp_path)


def test_status_command_reports_library_present_for_an_empty_library_with_settings(tmp_path):
    _make_database(tmp_path / "audiobook_studio.db", migrations=2, settings=True)
    result = subprocess.run(
        [sys.executable, "-m", "app.domain.demo_bundle", "status", "--base-dir", str(tmp_path)],
        cwd=REPO_ROOT, capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 1
    assert result.stdout.strip() == "library-present"


def test_restore_demo_bundle_extracts_supported_entries(tmp_path):
    bundle = tmp_path / "demo.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        archive.writestr("audiobook_studio.db", b"db")
        archive.writestr("projects/demo/text/ch1.txt", b"chapter")
        archive.writestr("voices/demo/profile.json", b"{}")

    target = tmp_path / "install"
    extracted = restore_demo_bundle(target, bundle)

    assert target.joinpath("audiobook_studio.db").read_bytes() == b"db"
    assert target.joinpath("projects/demo/text/ch1.txt").read_bytes() == b"chapter"
    assert target.joinpath("voices/demo/profile.json").read_bytes() == b"{}"
    assert len(extracted) == 3


def test_restore_demo_bundle_rejects_unexpected_entries(tmp_path):
    bundle = tmp_path / "demo.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        archive.writestr("uploads/covers/cover.png", b"bad")

    with pytest.raises(ValueError, match="Unsupported demo bundle entry"):
        restore_demo_bundle(tmp_path / "install", bundle)


@pytest.mark.parametrize("launcher", ["run.sh", "run.ps1"])
def test_launcher_invokes_the_module_at_its_real_import_path(launcher):
    """run.sh/run.ps1 shell out to `python -m app.domain.demo_bundle`; this module lives under
    app/domain/, not app/ directly, so a path drift here breaks demo-library install silently
    (the launcher treats the resulting ModuleNotFoundError as "no restore needed" and continues).
    """
    text = (REPO_ROOT / launcher).read_text()
    assert re.search(r"app\.domain\.demo_bundle", text), (
        f"{launcher} does not reference app.domain.demo_bundle by its real module path"
    )
    assert "app.demo_bundle" not in text.replace("app.domain.demo_bundle", ""), (
        f"{launcher} still references the stale app.demo_bundle module path"
    )


def test_restore_removes_stale_sqlite_sidecars_beside_the_database(tmp_path):
    """#343 finding 9: a -wal/-shm left from an earlier database would be replayed into the restored one."""
    bundle = tmp_path / "demo.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        archive.writestr("audiobook_studio.db", b"db")
    target = tmp_path / "install"
    target.mkdir()
    for suffix in ("-wal", "-shm", "-journal"):
        (target / f"audiobook_studio.db{suffix}").write_bytes(b"stale")
    (target / "other.db-wal").write_bytes(b"not ours")

    restore_demo_bundle(target, bundle)

    assert target.joinpath("audiobook_studio.db").read_bytes() == b"db"
    assert sorted(p.name for p in target.iterdir()) == ["audiobook_studio.db", "other.db-wal"]


def test_restore_writes_nothing_when_any_entry_is_rejected(tmp_path):
    bundle = tmp_path / "demo.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        archive.writestr("audiobook_studio.db", b"db")
        archive.writestr("projects/demo/project.json", b"{}")
        archive.writestr("../escape.txt", b"bad")
    target = tmp_path / "install"
    target.mkdir()
    (target / "audiobook_studio.db-wal").write_bytes(b"kept")

    with pytest.raises(ValueError):
        restore_demo_bundle(target, bundle)

    assert sorted(p.name for p in target.iterdir()) == ["audiobook_studio.db-wal"]


def test_launchers_keep_the_status_word_out_of_the_install_log():
    """#343 finding 10: the status check printed a stray restore-needed/library-present line."""
    run_sh = (REPO_ROOT / "run.sh").read_text()
    assert re.search(r"demo_bundle status --base-dir \"\$DATA_ROOT\" >/dev/null", run_sh)
    run_ps1 = (REPO_ROOT / "run.ps1").read_text()
    assert re.search(r'"status", "--base-dir", \$DataRoot\)\) \| Out-Null', run_ps1)


def test_shipped_demo_bundle_is_native_2_0_and_xtts_only(tmp_path):
    """#343: demo/demo.zip restores as a 2.0 library that needs no migration and holds only XTTS voices."""
    import json
    import sqlite3

    from app.db.migrations.registry import MIGRATIONS
    from app.domain.demo_bundle import ALLOWED_TOP_LEVEL
    from app.domain.projects.manifest import CURRENT_STORAGE_VERSION
    from app.domain.voices.manifest import CURRENT_VOICE_STORAGE_VERSION

    bundle = REPO_ROOT / "demo" / "demo.zip"
    with zipfile.ZipFile(bundle) as archive:
        names = [n for n in archive.namelist() if not n.endswith("/")]
    assert {name.split("/", 1)[0] for name in names} == ALLOWED_TOP_LEVEL
    assert not [n for n in names if "/m4b/" in n or "/audio/" in n or "/text/" in n], "v1 or export leftovers"

    restore_demo_bundle(tmp_path, bundle)
    for path in tmp_path.rglob("*"):
        if path.is_file() and path.suffix in {".json", ".txt"}:
            text = path.read_text(encoding="utf-8").lower()
            assert "voxtral" not in text and "elevenlabs" not in text, path

    for project_json in tmp_path.glob("projects/*/project.json"):
        assert json.loads(project_json.read_text())["version"] == CURRENT_STORAGE_VERSION

    voice_roots = [p for p in (tmp_path / "voices").iterdir() if p.is_dir()]
    assert voice_roots
    for root in voice_roots:
        assert json.loads((root / "voice.json").read_text())["version"] == CURRENT_VOICE_STORAGE_VERSION
        variants = [p for p in root.iterdir() if p.is_dir()]
        assert variants, root
        for variant in variants:
            profile = json.loads((variant / "profile.json").read_text())
            assert profile["engine"] == "xtts", variant
            assert profile["variant_name"] == variant.name
            assert (variant / "sample.mp3").is_file() and (variant / "latent.pth").is_file()

    conn = sqlite3.connect(tmp_path / "audiobook_studio.db")
    try:
        applied = {row[0] for row in conn.execute("SELECT version FROM schema_migrations")}
        assert applied == {m.version for m in MIGRATIONS}, "restore must run no schema migration"
        dump = "\n".join(conn.iterdump()).lower()
        assert "voxtral" not in dump and "elevenlabs" not in dump
        project_voice = conn.execute("SELECT speaker_profile_name FROM projects").fetchone()[0]
        assert project_voice, "the book needs a default voice so narration renders"
        listed = {
            root.name if variant.name == "Default" else f"{root.name} - {variant.name}"
            for root in voice_roots for variant in root.iterdir() if variant.is_dir()
        }
        referenced = {
            row[0] for row in conn.execute(
                "SELECT speaker_profile_name FROM projects UNION SELECT speaker_profile_name FROM characters "
                "UNION SELECT speaker_profile_name FROM chapters UNION SELECT speaker_profile_name FROM chapter_segments"
            ) if row[0]
        }
        assert referenced <= listed, f"voice names the voice list does not show: {referenced - listed}"
        done = conn.execute(
            "SELECT s.chapter_id, s.audio_file_path FROM chapter_segments s WHERE s.audio_status = 'done'"
        ).fetchall()
        assert done, "the rendered chapter's lines ship with their audio"
        project_dir = next((tmp_path / "projects").iterdir())
        for chapter_id, filename in done:
            assert (project_dir / "chapters" / chapter_id / "segments" / filename).is_file(), filename
        assert conn.execute("SELECT COUNT(*) FROM processing_queue").fetchone()[0] == 0
    finally:
        conn.close()
