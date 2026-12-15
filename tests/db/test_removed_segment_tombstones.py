"""A removed segment whose audio delete failed is reclaimed by a later segment_gc run.

Mocks only the filesystem unlink boundary; the sync, tombstone write and GC are real.
"""
from __future__ import annotations

import pathlib
import time
from unittest.mock import patch

import pytest

from app.db import update_segment
from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.migrations.registry import MIGRATIONS
from app.db.migrations.runner import run_migrations
from app.db.projects import create_project
from app.db.segment_gc import GC_TOMBSTONE_GRACE_PERIOD_SECONDS, reconcile_orphan_segment_files_for_project
from app.db.segments import get_chapter_segments, sync_chapter_segments


@pytest.fixture
def chapter_with_audio(db_conn, tmp_path):
    with get_connection() as conn:
        run_migrations(conn, MIGRATIONS)
    pid = create_project("P327", "/tmp")
    cid = create_chapter(pid, "C327", "One. Two.")
    with patch("app.core.config.PROJECTS_DIR", tmp_path):
        from app.core.config import get_chapter_dir

        seg_dir = get_chapter_dir(pid, cid) / "segments"
        seg_dir.mkdir(parents=True, exist_ok=True)
        segs = get_chapter_segments(cid)
        wavs = {}
        for seg in segs:
            wav = seg_dir / f"{seg['id']}.wav"
            wav.write_text("x")
            update_segment(seg["id"], audio_status="done", audio_file_path=wav.name, audio_generated_at=1.0)
            wavs[seg["id"]] = wav
        yield pid, cid, segs, wavs


def _tombstones(cid):
    with get_connection() as conn:
        return {r[0] for r in conn.execute(
            "SELECT filename FROM segment_audio_tombstones WHERE chapter_id = ?", (cid,)
        ).fetchall()}


def _failing_unlink(blocked_name):
    real = pathlib.Path.unlink

    def unlink(self, *args, **kwargs):
        if self.name == blocked_name:
            raise PermissionError("locked")
        return real(self, *args, **kwargs)

    return unlink


def test_removed_segment_with_failed_delete_is_reclaimed_by_gc(chapter_with_audio):
    pid, cid, segs, wavs = chapter_with_audio
    removed = wavs[segs[1]["id"]]

    with patch.object(pathlib.Path, "unlink", _failing_unlink(removed.name)):
        sync_chapter_segments(cid, "One.")

    assert removed.exists(), "the delete failed, so the file is still on disk"
    assert removed.name in _tombstones(cid)

    with get_connection() as conn:
        conn.execute(
            "UPDATE segment_audio_tombstones SET created_at = ? WHERE chapter_id = ?",
            (time.time() - GC_TOMBSTONE_GRACE_PERIOD_SECONDS - 60, cid),
        )
        conn.commit()

    summary = reconcile_orphan_segment_files_for_project(pid)

    assert not removed.exists()
    assert wavs[segs[0]["id"]].exists()
    assert summary["orphans_deleted"] == 1


def test_gc_clears_a_tombstone_whose_file_is_already_gone(chapter_with_audio):
    pid, cid, segs, wavs = chapter_with_audio
    sync_chapter_segments(cid, "One.")

    assert not wavs[segs[1]["id"]].exists()
    assert _tombstones(cid), "a removed segment is tombstoned even when the delete works"

    reconcile_orphan_segment_files_for_project(pid)

    assert _tombstones(cid) == set()


def test_sync_works_on_a_schema_without_the_tombstone_table(chapter_with_audio):
    pid, cid, segs, wavs = chapter_with_audio
    with get_connection() as conn:
        conn.execute("DROP TABLE segment_audio_tombstones")
        conn.commit()

    result = sync_chapter_segments(cid, "One.")

    assert result["success"] is True
    assert not wavs[segs[1]["id"]].exists()
