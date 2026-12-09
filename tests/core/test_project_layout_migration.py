import threading
from unittest.mock import patch

import pytest

from app.core import config
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.domain.projects.manifest import CURRENT_STORAGE_VERSION, get_storage_version
from app.domain.projects.migration import migrate_project_to_v2
from app.storage.manager import get_storage_manager


def _make_v1_project(name: str, audio: bytes = b"RIFFaudio", text: str = "chapter text"):
    """A project row plus chapter laid out in the v1 flat audio/ and text/ folders."""
    project_id = create_project(name)
    chapter_id = create_chapter(project_id, "Chapter One")
    root = config.PROJECTS_DIR / project_id
    (root / "project.json").unlink()  # v1 projects predate the manifest
    (root / "audio").mkdir(parents=True)
    (root / "text").mkdir(parents=True)
    (root / "audio" / f"{chapter_id}.wav").write_bytes(audio)
    (root / "text" / f"{chapter_id}.txt").write_text(text, encoding="utf-8")
    return project_id, chapter_id, root


def _run_startup():
    import app.api.web as web

    with patch("app.core.boot.run_startup_recovery"), patch("app.engines.watchdog.start_watchdog"):
        web.startup_event()
        for t in threading.enumerate():
            if t.name == "StudioBoot":
                t.join(timeout=5)


def _snapshot(root):
    return {
        str(p.relative_to(root)): (p.stat().st_mtime_ns, p.read_bytes())
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


def test_v1_project_is_readable_after_boot():
    project_id, chapter_id, _root = _make_v1_project("Flat Book", audio=b"RIFFwav", text="hello")
    storage = get_storage_manager()
    assert storage.resolve_chapter_asset_path(project_id, chapter_id, "audio") is None

    _run_startup()

    audio = storage.resolve_chapter_asset_path(project_id, chapter_id, "audio")
    text = storage.resolve_chapter_asset_path(project_id, chapter_id, "text")
    assert audio is not None and audio.read_bytes() == b"RIFFwav"
    assert text is not None and text.read_text(encoding="utf-8") == "hello"


def test_second_boot_changes_nothing_and_one_broken_project_does_not_stop_others():
    from app.core.boot import run_project_layout_migration

    broken_id, _c, _r = _make_v1_project("Broken")
    good_id, good_chapter, good_root = _make_v1_project("Good")
    real = migrate_project_to_v2

    def flaky(project_id):
        if project_id == broken_id:
            raise RuntimeError("disk exploded")
        return real(project_id)

    with patch("app.domain.projects.migration.migrate_project_to_v2", side_effect=flaky):
        run_project_layout_migration()

    assert get_storage_version(good_root) == CURRENT_STORAGE_VERSION
    assert get_storage_manager().resolve_chapter_asset_path(good_id, good_chapter, "audio") is not None

    before = _snapshot(good_root)
    run_project_layout_migration()
    assert _snapshot(good_root) == before


def test_interrupted_copy_leaves_source_and_rerun_completes():
    project_id, chapter_id, root = _make_v1_project("Interrupted", audio=b"A" * 4096)
    source = root / "audio" / f"{chapter_id}.wav"

    def truncated_copy(src, dst, *args, **kwargs):
        with open(dst, "wb") as f:
            f.write(b"A" * 10)
        return dst

    with patch("app.domain.projects.migration.shutil.copyfile", side_effect=truncated_copy):
        assert migrate_project_to_v2(project_id) is False

    assert source.read_bytes() == b"A" * 4096
    assert get_storage_version(root) < CURRENT_STORAGE_VERSION

    assert migrate_project_to_v2(project_id) is True
    assert (root / "chapters" / chapter_id / "chapter.wav").read_bytes() == b"A" * 4096
    assert not source.exists()


def test_rerun_after_copy_but_before_source_removal_leaves_no_duplicate():
    project_id, chapter_id, root = _make_v1_project("Half done", audio=b"WAV")
    nested = root / "chapters" / chapter_id
    nested.mkdir(parents=True, exist_ok=True)
    (nested / "chapter.wav").write_bytes(b"WAV")

    assert migrate_project_to_v2(project_id) is True

    assert not (root / "audio" / f"{chapter_id}.wav").exists()
    assert not list(nested.glob("legacy_audio_*"))


def test_legacy_file_with_different_content_is_never_deleted():
    project_id, chapter_id, root = _make_v1_project("Conflict", audio=b"OLD")
    nested = root / "chapters" / chapter_id
    nested.mkdir(parents=True, exist_ok=True)
    (nested / "chapter.wav").write_bytes(b"NEW")
    (nested / "legacy_audio_0.wav").write_bytes(b"OTHER")
    stray = root / "audio" / "unrelated.wav"
    stray.write_bytes(b"keep me")

    assert migrate_project_to_v2(project_id) is True

    assert (root / "audio" / f"{chapter_id}.wav").read_bytes() == b"OLD"
    assert (nested / "chapter.wav").read_bytes() == b"NEW"
    assert (nested / "legacy_audio_0.wav").read_bytes() == b"OTHER"
    assert stray.read_bytes() == b"keep me"
