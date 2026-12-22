"""#424: after a text resync, the chapter queue renders only the changed segments.

A rendered chapter is edited in one paragraph; the real sync keeps the audio
rows of untouched segments, and the queue's reuse gate (validated artifact
metadata, never bare file existence) selects only the new or edited segment.
"""

from __future__ import annotations

import wave
from unittest.mock import patch

from app.api.routers.generation_shared import _build_chapter_synthesis_task
from app.core.config import get_chapter_dir
from app.db import update_segment
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, sync_chapter_segments

ORIGINAL = "First paragraph here. Second paragraph here. Third paragraph here."
EDITED = "First paragraph here. Second paragraph changed. Third paragraph here."


def _wav(path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(22050)
        wf.writeframes(b"\x00\x00" * 22050)


def _task(pid, cid, segments, **kw):
    with patch("app.db.segments.get_chapter_segments", return_value=segments), \
         patch("app.api.routers.generation_shared.create_orchestrator"):
        return _build_chapter_synthesis_task(
            task_id="t-resync", engine_id="xtts", chapter_id=cid, project_id=pid,
            output_path="out.wav", active_profile=None, text_content=EDITED, voice_ref=None,
            display_title="T", is_bake=False, safe_mode=True, make_mp3=False,
            synthesis_settings={}, **kw,
        )


def _rendered_chapter():
    pid = create_project("P-resync-queue")
    cid = create_chapter(pid, "C-resync-queue", text_content=ORIGINAL)
    sync_chapter_segments(cid, ORIGINAL)
    chapter_dir = get_chapter_dir(pid, cid)
    for seg in get_chapter_segments(cid):
        _wav(chapter_dir / "segments" / f"{seg['id']}.wav")
        update_segment(seg["id"], audio_status="done", audio_file_path=f"{seg['id']}.wav")
    return pid, cid


def _verdict(task):
    return {
        g["segments"][0]["text_content"].strip(): task._needs_render_fn(g)
        for g in task._build_groups()
    }


def test_resync_queue_renders_only_the_edited_segment(orchestrator):
    """R1 revert-check: with force_rerender=True (the old resync call) every group renders."""
    pid, cid = _rendered_chapter()
    sync_chapter_segments(cid, EDITED)

    task = _task(pid, cid, get_chapter_segments(cid))

    assert _verdict(task) == {
        "First paragraph here.": False,
        "Second paragraph changed.": True,
        "Third paragraph here.": False,
    }


def test_the_old_forced_resync_call_would_render_every_segment(orchestrator):
    pid, cid = _rendered_chapter()
    sync_chapter_segments(cid, EDITED)

    task = _task(pid, cid, get_chapter_segments(cid), force_rerender=True)

    assert task._needs_render_fn is None


def test_unchanged_segment_with_a_missing_file_is_still_rendered(orchestrator):
    """Reuse is decided by the validated artifact, not by the row saying done."""
    pid, cid = _rendered_chapter()
    sync_chapter_segments(cid, EDITED)
    first = get_chapter_segments(cid)[0]
    (get_chapter_dir(pid, cid) / "segments" / f"{first['id']}.wav").unlink()

    task = _task(pid, cid, get_chapter_segments(cid))

    assert _verdict(task)["First paragraph here."] is True
