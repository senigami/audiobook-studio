import re
import zipfile
from pathlib import Path

import pytest

from app.domain.demo_bundle import demo_restore_needed, restore_demo_bundle

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_demo_restore_needed_only_when_library_is_empty(tmp_path):
    assert demo_restore_needed(tmp_path)

    (tmp_path / "audiobook_studio.db").write_bytes(b"sqlite bootstrap")
    assert demo_restore_needed(tmp_path)

    (tmp_path / "projects").mkdir()
    assert demo_restore_needed(tmp_path)

    (tmp_path / "projects" / "example").mkdir()
    assert not demo_restore_needed(tmp_path)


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
