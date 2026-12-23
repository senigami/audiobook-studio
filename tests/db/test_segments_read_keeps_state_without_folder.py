"""#526: reading a chapter's lines never resets finished lines just because
the segments folder cannot be seen."""
from __future__ import annotations

import os
import shutil
from unittest.mock import patch

from app.core.config import get_chapter_dir
from app.db import update_segments_bulk
from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, sync_chapter_segments


def _finished_chapter():
    pid = create_project("Folder")
    cid = create_chapter(pid, "C", text_content="One line. Two lines.")
    sync_chapter_segments(cid, "One line. Two lines.")
    seg_dir = get_chapter_dir(pid, cid) / "segments"
    seg_dir.mkdir(parents=True, exist_ok=True)
    ids = [row["id"] for row in get_chapter_segments(cid)]
    for sid in ids:
        (seg_dir / f"{sid}.wav").write_bytes(b"RIFF")
        update_segments_bulk([sid], audio_status="done", audio_file_path=f"{sid}.wav")
    return cid, seg_dir, ids


def _stored(ids):
    with get_connection() as conn:
        rows = conn.execute(
            f"SELECT id, audio_status, audio_file_path FROM chapter_segments WHERE id IN ({','.join('?' * len(ids))})",
            ids,
        ).fetchall()
    return {row["id"]: (row["audio_status"], row["audio_file_path"]) for row in rows}


def test_missing_chapter_folder_keeps_finished_lines():
    """R1: a folder that cannot be seen (an unmounted drive) counted as "every
    file missing" and the read wrote every done line back to unprocessed."""
    cid, seg_dir, ids = _finished_chapter()
    shutil.rmtree(seg_dir.parent)

    rows = get_chapter_segments(cid)

    assert [row["audio_status"] for row in rows] == ["done", "done"]
    assert _stored(ids) == {sid: ("done", f"{sid}.wav") for sid in ids}


def test_unreadable_segments_folder_keeps_finished_lines():
    """R1: a listing that fails behaved the same as a missing folder."""
    cid, _seg_dir, ids = _finished_chapter()

    with patch("app.db.segments.os.scandir", side_effect=PermissionError("unreadable")):
        get_chapter_segments(cid)

    assert _stored(ids) == {sid: ("done", f"{sid}.wav") for sid in ids}


def test_a_file_missing_from_a_readable_folder_still_heals():
    """Control: the self-heal still clears a line whose file is gone."""
    cid, seg_dir, ids = _finished_chapter()
    os.remove(seg_dir / f"{ids[0]}.wav")

    get_chapter_segments(cid)

    assert _stored(ids) == {ids[0]: ("unprocessed", None), ids[1]: ("done", f"{ids[1]}.wav")}
