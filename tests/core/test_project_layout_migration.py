import errno
import json
from pathlib import Path
import logging
import shutil
import threading
from unittest.mock import patch

import pytest

from app.core import config
from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.reconcile import reconcile_project_audio
from app.db.segments import get_chapter_segments
from app.db.projects import create_project
from app.domain.projects.manifest import CURRENT_STORAGE_VERSION, get_storage_version
from app.domain.projects.migration import migrate_project_to_v2
from app.storage.manager import get_storage_manager


def _sql(query, args=()):
    with get_connection() as conn:
        conn.execute(query, args)
        conn.commit()


def _chapter_row(chapter_id):
    with get_connection() as conn:
        return tuple(conn.execute(
            "SELECT audio_status, audio_file_path FROM chapters WHERE id=?", (chapter_id,)
        ).fetchone())


def _make_v1_project(name: str, audio: bytes = b"RIFFaudio", text: str = "chapter text", chapter_text=None):
    """A project row plus chapter laid out in the v1 flat audio/ and text/ folders."""
    project_id = create_project(name)
    chapter_id = create_chapter(project_id, "Chapter One", chapter_text)
    root = config.PROJECTS_DIR / project_id
    (root / "project.json").unlink()  # v1 projects predate the manifest
    (root / "audio").mkdir(parents=True)
    (root / "text").mkdir(parents=True)
    (root / "audio" / f"{chapter_id}.wav").write_bytes(audio)
    _sql("UPDATE chapters SET audio_status='done', audio_file_path=? WHERE id=?", (f"{chapter_id}.wav", chapter_id))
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

    with patch("app.domain.projects.migration.os.link", side_effect=OSError(errno.EXDEV, "cross-device")), \
         patch("app.domain.projects.migration.shutil.copyfile", side_effect=truncated_copy):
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


def test_chapter_row_follows_the_moved_audio_and_survives_reconcile():
    project_id, chapter_id, _root = _make_v1_project("Row follows")
    assert _chapter_row(chapter_id) == ("done", f"{chapter_id}.wav")

    assert migrate_project_to_v2(project_id) is True

    assert _chapter_row(chapter_id) == ("done", "chapter.wav")
    reconcile_project_audio(project_id)
    assert _chapter_row(chapter_id) == ("done", "chapter.wav")

    # The same lookup assembly makes for each chapter it is asked to join.
    status, recorded = _chapter_row(chapter_id)
    resolved = get_storage_manager().resolve_chapter_asset_path(project_id, chapter_id, "audio", filename=recorded)
    assert status == "done" and resolved is not None and resolved.exists()


def test_unreadable_manifest_is_left_byte_for_byte_and_project_skipped():
    from app.core.boot import run_project_layout_migration

    project_id, chapter_id, root = _make_v1_project("Corrupt manifest")
    (root / "project.json").write_bytes(b"{not json \xff")
    before = _snapshot(root)

    run_project_layout_migration()
    assert migrate_project_to_v2(project_id) is False

    assert _snapshot(root) == before
    assert (root / "project.json").read_bytes() == b"{not json \xff"
    assert _chapter_row(chapter_id) == ("done", f"{chapter_id}.wav")


def test_manifestless_project_without_v1_folders_is_not_treated_as_v1():
    project_id = create_project("Plain v2")
    chapter_id = create_chapter(project_id, "Ch", "Alpha sentence. Beta sentence.")
    root = config.PROJECTS_DIR / project_id
    (root / "project.json").unlink()

    assert migrate_project_to_v2(project_id) is False

    assert not (root / "project.json").exists()


def test_invalidated_segment_with_old_wav_on_disk_stays_unprocessed():
    project_id, chapter_id, root = _make_v1_project("Invalidated", chapter_text="Alpha sentence. Beta sentence.")
    sid = get_chapter_segments(chapter_id)[0]["id"]
    # Invalidated row (status reset, path cleared) while its old v1 chunk still sits in audio/.
    _sql("UPDATE chapter_segments SET audio_status='unprocessed', audio_file_path=NULL WHERE id=?", (sid,))
    (root / "audio" / f"chunk_{sid}.wav").write_bytes(b"OLD CHUNK")

    assert migrate_project_to_v2(project_id) is True

    with get_connection() as conn:
        row = tuple(conn.execute(
            "SELECT audio_status, audio_file_path FROM chapter_segments WHERE id=?", (sid,)
        ).fetchone())
    assert row == ("unprocessed", None)


def test_each_copy_uses_its_own_temp_name_and_ignores_leftover_temp_files():
    from app.domain.projects.migration import _relocate_file

    project_id, chapter_id, root = _make_v1_project("Temp names", audio=b"GOOD" * 100)
    nested = root / "chapters" / chapter_id
    (nested / "chapter.wav.part").write_bytes(b"GOOD" * 10)  # leftover from an older run
    real_copy = shutil.copyfile
    destinations = []

    def recording_copy(src, dst, *args, **kwargs):
        destinations.append(dst)
        return real_copy(src, dst, *args, **kwargs)

    with patch("app.domain.projects.migration.os.link", side_effect=OSError(errno.EXDEV, "cross-device")), \
         patch("app.domain.projects.migration.shutil.copyfile", side_effect=recording_copy):
        assert migrate_project_to_v2(project_id) is True
        # Two copies to the very same target, as two overlapping runs would make.
        target = nested / "again.bin"
        scratch = root / "again-source.bin"
        for _ in range(2):
            scratch.write_bytes(b"X")
            _relocate_file(str(scratch), str(target))
            target.unlink()

    again = [d for d in destinations if str(d).startswith(str(nested / "again.bin"))]
    assert len(again) == 2 and again[0] != again[1]
    assert len(set(destinations)) == len(destinations)
    assert (nested / "chapter.wav").read_bytes() == b"GOOD" * 100
    assert (nested / "chapter.wav.part").read_bytes() == b"GOOD" * 10


def test_seg_named_v1_segment_audio_is_moved_and_relinked():
    project_id, chapter_id, root = _make_v1_project("Seg names", chapter_text="Alpha sentence. Beta sentence.")
    sid = get_chapter_segments(chapter_id)[0]["id"]
    _sql("UPDATE chapter_segments SET audio_status='done', audio_file_path=? WHERE id=?", (f"seg_{sid}.wav", sid))
    (root / "audio" / f"seg_{sid}.wav").write_bytes(b"SEGAUDIO")

    assert migrate_project_to_v2(project_id) is True

    moved = root / "chapters" / chapter_id / "segments" / f"{sid}.wav"
    assert moved.read_bytes() == b"SEGAUDIO"
    assert not (root / "audio" / f"seg_{sid}.wav").exists()
    with get_connection() as conn:
        row = tuple(conn.execute(
            "SELECT audio_status, audio_file_path FROM chapter_segments WHERE id=?", (sid,)
        ).fetchone())
    assert row == ("done", f"{sid}.wav")


def test_same_device_move_makes_no_copy():
    project_id, chapter_id, root = _make_v1_project("Same device", audio=b"BIG" * 1000)

    with patch("app.domain.projects.migration.shutil.copyfile", side_effect=AssertionError("copied")):
        assert migrate_project_to_v2(project_id) is True

    assert (root / "chapters" / chapter_id / "chapter.wav").read_bytes() == b"BIG" * 1000
    assert not (root / "audio" / f"{chapter_id}.wav").exists()


def test_cross_device_move_still_verifies_before_removing_the_source():
    project_id, chapter_id, root = _make_v1_project("Cross device", audio=b"DATA" * 500)
    source = root / "audio" / f"{chapter_id}.wav"
    exdev = OSError(errno.EXDEV, "cross-device")

    def short_copy(src, dst, *args, **kwargs):
        with open(dst, "wb") as f:
            f.write(b"DA")

    with patch("app.domain.projects.migration.os.link", side_effect=exdev), \
         patch("app.domain.projects.migration.shutil.copyfile", side_effect=short_copy):
        assert migrate_project_to_v2(project_id) is False
    assert source.read_bytes() == b"DATA" * 500

    with patch("app.domain.projects.migration.os.link", side_effect=exdev):
        assert migrate_project_to_v2(project_id) is True
    assert (root / "chapters" / chapter_id / "chapter.wav").read_bytes() == b"DATA" * 500
    assert not source.exists()


def test_boot_logs_how_many_projects_need_migration_and_how_many_finished():
    from app.core.boot import run_project_layout_migration

    # The DB is shared across the session; the migration only sees the projects this test made.
    mine = [_make_v1_project("Log one")[0], _make_v1_project("Log two")[0], create_project("Already v2")]

    class _Collect(logging.Handler):
        def __init__(self):
            super().__init__(logging.INFO)
            self.messages = []

        def emit(self, record):
            self.messages.append(record.getMessage())

    boot_logger = logging.getLogger("app.core.boot")
    collector = _Collect()
    previous_level = boot_logger.level
    boot_logger.addHandler(collector)
    boot_logger.setLevel(logging.INFO)
    try:
        with patch("app.db.projects.list_projects", return_value=[{"id": pid} for pid in mine]):
            run_project_layout_migration()
    finally:
        boot_logger.removeHandler(collector)
        boot_logger.setLevel(previous_level)

    messages = collector.messages
    assert any("2 project(s) need the v2 layout migration" in m for m in messages)
    assert any("finished, 2 of 2 migrated" in m for m in messages)


def test_link_refuses_a_destination_that_appears_with_different_bytes(tmp_path):
    from app.domain.projects.migration import _relocate_file

    src, dest = tmp_path / "src.wav", tmp_path / "dest.wav"
    src.write_bytes(b"SOURCE")

    def link_losing_the_race(source, target, *args, **kwargs):
        Path(target).write_bytes(b"SOMEONE ELSE")
        raise FileExistsError(target)

    with patch("app.domain.projects.migration.os.link", side_effect=link_losing_the_race), \
         patch("app.domain.projects.migration.shutil.copyfile", side_effect=AssertionError("copied over it")):
        assert _relocate_file(str(src), str(dest)) is None

    assert src.read_bytes() == b"SOURCE"
    assert dest.read_bytes() == b"SOMEONE ELSE"


def test_copy_fallback_never_replaces_a_destination_that_appears_meanwhile(tmp_path):
    from app.domain.projects.migration import _relocate_file

    src, dest = tmp_path / "src.wav", tmp_path / "dest.wav"
    src.write_bytes(b"SOURCE")

    def no_hard_links(source, target, *args, **kwargs):
        if str(target) == str(dest):
            dest.write_bytes(b"SOMEONE ELSE")  # lands between the exists check and the placement
        raise OSError(errno.EPERM, "no hard links")

    with patch("app.domain.projects.migration.os.link", side_effect=no_hard_links):
        assert _relocate_file(str(src), str(dest)) is None

    assert src.read_bytes() == b"SOURCE"
    assert dest.read_bytes() == b"SOMEONE ELSE"
    assert not list(tmp_path.glob("*.part"))


class _Collect(logging.Handler):
    def __init__(self):
        super().__init__(logging.INFO)
        self.records = []

    def emit(self, record):
        self.records.append((record.levelno, record.getMessage()))


def _collect_logs(*names):
    collector = _Collect()
    saved = []
    for name in names:
        lg = logging.getLogger(name)
        saved.append((lg, lg.level))
        lg.addHandler(collector)
        lg.setLevel(logging.INFO)

    def stop():
        for lg, level in saved:
            lg.removeHandler(collector)
            lg.setLevel(level)

    return collector, stop


def test_projects_with_nothing_to_move_are_not_pending_or_warned_about_and_a_second_boot_is_quiet():
    from app.core.boot import run_project_layout_migration

    manifestless = create_project("No manifest, no v1 folders")
    (config.PROJECTS_DIR / manifestless / "project.json").unlink()
    real_v1, _c, _r = _make_v1_project("Real v1")
    mine = [{"id": manifestless}, {"id": real_v1}]

    with patch("app.db.projects.list_projects", return_value=mine):
        collector, stop = _collect_logs("app.core.boot", "app.domain.projects.migration")
        try:
            run_project_layout_migration()
            first = list(collector.records)
            collector.records.clear()
            run_project_layout_migration()
            second = list(collector.records)
        finally:
            stop()

    assert any("1 project(s) need the v2 layout migration" in m for _l, m in first)
    assert not [m for lvl, m in first if lvl >= logging.WARNING]
    assert second == []


def test_unrecognised_files_left_in_the_legacy_folders_are_named_in_one_warning():
    project_id, chapter_id, root = _make_v1_project("Leftovers")
    (root / "audio" / "mystery.flac").write_bytes(b"?")
    (root / "text" / "notes.md").write_text("n")
    collector, stop = _collect_logs("app.domain.projects.migration")
    try:
        assert migrate_project_to_v2(project_id) is True
    finally:
        stop()

    warnings = [m for lvl, m in collector.records if lvl == logging.WARNING and project_id in m]
    assert len(warnings) == 1
    assert "audio/mystery.flac" in warnings[0] and "text/notes.md" in warnings[0]
    assert (root / "audio" / "mystery.flac").exists()


def test_unreadable_manifest_gets_one_warning_per_boot_and_is_not_pending():
    from app.core.boot import run_project_layout_migration

    project_id, _chapter_id, root = _make_v1_project("Damaged")
    (root / "project.json").write_bytes(b"{broken")

    with patch("app.db.projects.list_projects", return_value=[{"id": project_id}]):
        collector, stop = _collect_logs("app.core.boot", "app.domain.projects.migration")
        try:
            run_project_layout_migration()
        finally:
            stop()

    warnings = [m for lvl, m in collector.records if lvl == logging.WARNING]
    assert len(warnings) == 1 and project_id in warnings[0]
    assert not [m for _l, m in collector.records if "need the v2 layout migration" in m]


def _flat_v1_voice(folder: str, profile: dict) -> Path:
    voice_dir = config.VOICES_DIR / folder
    voice_dir.mkdir(parents=True)
    (voice_dir / "profile.json").write_text(json.dumps(profile), encoding="utf-8")
    (voice_dir / "sample.mp3").write_bytes(b"mp3")
    return voice_dir


def test_v1_voices_speakers_and_line_voices_are_upgraded_at_boot():
    """#343 findings 7 and 8: a v1 library is fully upgraded by startup alone.

    Voices move to the v2 layout during startup (not on the first voices-list
    call), a speaker default that names no profile ("Vlad_1") is repointed, voice
    references take the names the voice list shows, and a line whose voice v1
    copied from its character follows the character again.
    A line voice that resolves elsewhere, or not at all, is the user's and stays.
    """
    from app.db.characters import create_character
    from app.db.speakers_crud import create_speaker, get_speaker

    _flat_v1_voice("Vlad - Young", {"speaker_id": "vlad-id", "variant_name": "Young"})
    _flat_v1_voice("Mira", {"speaker_id": "mira-id", "variant_name": "Calm"})
    speaker_id = create_speaker("Vlad", default_profile_name="Vlad_1")
    project_id, chapter_id, _root = _make_v1_project(
        "Voices Book", chapter_text="First line here. Second line here. Third line here. Fourth line here."
    )
    character_id = create_character(project_id, "Vee", speaker_profile_name="Vlad")
    with get_connection() as conn:
        segment_ids = [row[0] for row in conn.execute(
            "SELECT id FROM chapter_segments WHERE chapter_id=? ORDER BY segment_order", (chapter_id,)
        ).fetchall()]
    assert len(segment_ids) >= 4
    line_voices = ["Vlad - Young", "Mira", "Gone - Away", None]
    for segment_id, voice in zip(segment_ids, line_voices):
        _sql("UPDATE chapter_segments SET character_id=?, speaker_profile_name=? WHERE id=?", (character_id, voice, segment_id))
    _sql("UPDATE projects SET speaker_profile_name='Mira' WHERE id=?", (project_id,))

    _run_startup()

    young = config.VOICES_DIR / "Vlad" / "Young" / "profile.json"
    assert json.loads(young.read_text(encoding="utf-8"))["engine"] == "xtts"
    assert (config.VOICES_DIR / "Mira" / "Calm" / "sample.mp3").exists()
    assert not (config.VOICES_DIR / "Vlad - Young").exists()
    assert get_speaker(speaker_id)["default_profile_name"] == "Vlad"
    with get_connection() as conn:
        after = dict(conn.execute(
            "SELECT id, speaker_profile_name FROM chapter_segments WHERE chapter_id=?", (chapter_id,)
        ).fetchall())
    # References use the names the voice list shows ("Mira" is listed as "Mira - Calm").
    assert [after[sid] for sid in segment_ids[:4]] == [None, "Mira - Calm", "Gone - Away", None]
    with get_connection() as conn:
        assert conn.execute("SELECT speaker_profile_name FROM characters WHERE id=?", (character_id,)).fetchone()[0] == "Vlad - Young"
        assert conn.execute("SELECT speaker_profile_name FROM projects WHERE id=?", (project_id,)).fetchone()[0] == "Mira - Calm"


def test_speaker_default_that_names_a_real_variant_is_kept():
    """Only a default naming no existing profile is repointed; a user's variant choice stays."""
    from app.db.migration import migrate_voice_profiles
    from app.db.speakers_crud import create_speaker, get_speaker
    from app.domain.voices.migration import migrate_voices_to_v2

    _flat_v1_voice("Drac - Angry", {"speaker_id": "drac-id", "variant_name": "Angry"})
    _flat_v1_voice("Drac - Calm", {"speaker_id": "drac-id", "variant_name": "Calm"})
    kept_id = create_speaker("Drac", default_profile_name="Drac - Calm")
    assert migrate_voices_to_v2() is True

    migrate_voice_profiles()

    assert get_speaker(kept_id)["default_profile_name"] == "Drac - Calm"


def test_chosen_variant_stays_the_default_beside_a_default_variant():
    from app.db.migration import migrate_voice_profiles
    from app.db.speakers_crud import create_speaker, get_speaker

    for variant in ("Default", "Calm"):
        folder = config.VOICES_DIR / "Vera" / variant
        folder.mkdir(parents=True)
        (folder / "profile.json").write_text(json.dumps({"variant_name": variant}), encoding="utf-8")
    (config.VOICES_DIR / "Vera" / "voice.json").write_text(json.dumps({"version": 2, "name": "Vera"}), encoding="utf-8")
    kept_id = create_speaker("Vera", default_profile_name="Vera - Calm")

    migrate_voice_profiles()
    migrate_voice_profiles()

    assert get_speaker(kept_id)["default_profile_name"] == "Vera - Calm"
