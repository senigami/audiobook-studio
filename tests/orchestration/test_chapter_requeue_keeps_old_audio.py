"""Requeueing a finished chapter keeps its audio until the new render succeeds.

Mocks nothing but the engine boundary: a scripted fan-out task stands in for the render.
The real add_to_queue, segment save, orchestrator `_dispatch` and cleanup run.
Ages are set with os.utime, never a sleep.
"""
from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from app.core.config import get_chapter_dir
from app.db import update_segment
from app.db.chapters import create_chapter, get_chapter
from app.db.projects import create_project
from app.db.queue import add_to_queue, get_queue
from app.db.segments import get_chapter_segments, sync_chapter_segments
from app.orchestration.scheduler.orchestrator_helpers import OrchestratorHelpersMixin
from app.orchestration.tasks.base import TaskContext, TaskResult

LONG_AGO = 3600.0


class _Orchestrator(OrchestratorHelpersMixin):
    def _publish_chapter_dispatch_eta(self, *, task, context):  # boundary: ETA frames are not under test
        return None


class _ScriptedChapterTask:
    """Fan-out parent whose render is a callable; the engine boundary."""

    is_chapter_fanout = True

    def __init__(self, render):
        self._render = render

    def run(self) -> TaskResult:
        return self._render()


@pytest.fixture
def chapter():
    pid = create_project("P-requeue")
    cid = create_chapter(pid, "C-requeue", "One. Two.")
    chapter_dir = get_chapter_dir(pid, cid)
    (chapter_dir / "segments").mkdir(parents=True, exist_ok=True)
    return pid, cid, chapter_dir


def _old(path: Path, data: bytes = b"old") -> Path:
    path.write_bytes(data)
    stamp = time.time() - LONG_AGO
    os.utime(path, (stamp, stamp))
    return path


def _new(path: Path, data: bytes) -> None:
    """Write a render's output with a time clearly after the render began: file clocks are coarse."""
    path.write_bytes(data)
    stamp = time.time() + 1
    os.utime(path, (stamp, stamp))


def _context(pid, cid, output: Path) -> TaskContext:
    return TaskContext(
        task_id="job-1",
        task_type="synthesis",
        project_id=pid,
        chapter_id=cid,
        payload={"scope": "chapter", "output_path": str(output)},
    )


def _dispatch(render, pid, cid, output):
    return _Orchestrator()._dispatch(task=_ScriptedChapterTask(render), context=_context(pid, cid, output))


def test_enqueue_keeps_the_finished_chapter_audio(chapter):
    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")

    assert add_to_queue(pid, cid) is not None

    assert old_wav.exists()


def test_enqueue_keeps_the_chapter_audio_when_a_line_was_left_processing(chapter):
    pid, cid, chapter_dir = chapter
    sync_chapter_segments(cid, "One. Two.")
    stuck = get_chapter_segments(cid)[0]["id"]
    update_segment(stuck, audio_status="processing")
    old_wav = _old(chapter_dir / "chapter.wav")
    partial = _old(chapter_dir / "segments" / f"{stuck}.wav")

    assert add_to_queue(pid, cid) is not None

    assert old_wav.exists()
    assert not partial.exists()


def test_failed_new_render_keeps_old_audio_and_chapter_is_not_done(chapter):
    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")
    add_to_queue(pid, cid)

    result = _dispatch(lambda: TaskResult(status="failed", message="engine down"), pid, cid, old_wav)

    assert result.status == "failed"
    assert old_wav.read_bytes() == b"old"
    assert [row["status"] for row in get_queue() if row["chapter_id"] == cid] == ["queued"]
    assert get_chapter(cid)["audio_status"] != "done"


def test_completed_result_with_only_the_old_file_does_not_count_as_a_new_render(chapter):
    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")
    old_mp3 = _old(chapter_dir / "chapter.mp3")
    add_to_queue(pid, cid)

    # Reports completed but never wrote anything: the old file must not be read as the new render.
    _dispatch(lambda: TaskResult(status="completed"), pid, cid, old_wav)

    assert old_wav.exists()
    assert old_mp3.exists()


def test_first_segment_saved_keeps_old_audio_until_the_chapter_finishes(chapter):
    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")
    old_mp3 = _old(chapter_dir / "chapter.mp3")
    add_to_queue(pid, cid)
    first = get_chapter_segments(cid)[0]

    def render_one_segment_then_fail():
        seg_wav = chapter_dir / "segments" / f"{first['id']}.wav"
        seg_wav.write_bytes(b"seg")
        update_segment(first["id"], audio_status="done", audio_file_path=seg_wav.name, audio_generated_at=time.time())
        return TaskResult(status="failed", message="second segment failed")

    result = _dispatch(render_one_segment_then_fail, pid, cid, old_wav)

    assert result.status == "failed"
    assert get_chapter_segments(cid)[0]["audio_status"] == "done"
    assert old_wav.exists()
    assert old_mp3.exists()


def test_whole_chapter_success_replaces_the_old_audio(chapter):
    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")
    old_mp3 = _old(chapter_dir / "chapter.mp3")
    old_m4a = _old(chapter_dir / "chapter.m4a")
    add_to_queue(pid, cid)

    def render():
        _new(old_wav, b"new wav")
        return TaskResult(status="completed")

    result = _dispatch(render, pid, cid, old_wav)

    assert result.status == "completed"
    assert old_wav.read_bytes() == b"new wav"
    assert not old_mp3.exists()
    assert not old_m4a.exists()


def test_success_keeps_every_output_the_new_render_wrote(chapter):
    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")
    old_mp3 = _old(chapter_dir / "chapter.mp3")
    add_to_queue(pid, cid)

    def render():
        _new(old_wav, b"new wav")
        _new(old_mp3, b"new mp3")
        return TaskResult(status="completed")

    _dispatch(render, pid, cid, old_wav)

    assert old_wav.read_bytes() == b"new wav"
    assert old_mp3.read_bytes() == b"new mp3"


def test_segment_scoped_task_never_cleans_chapter_audio(chapter):
    pid, cid, chapter_dir = chapter
    old_mp3 = _old(chapter_dir / "chapter.mp3")
    new_wav = chapter_dir / "chapter.wav"
    context = TaskContext(
        task_id="job-2", task_type="synthesis", project_id=pid, chapter_id=cid,
        payload={"scope": "job", "output_path": str(new_wav)},
    )

    def render():
        new_wav.write_bytes(b"seg")
        return TaskResult(status="completed")

    _Orchestrator()._dispatch(task=_ScriptedChapterTask(render), context=context)

    assert old_mp3.exists()


def test_reconcile_after_a_failed_rerender_readopts_the_old_audio_as_done(chapter):
    from app.db.reconcile import reconcile_project_audio

    pid, cid, chapter_dir = chapter
    old_wav = _old(chapter_dir / "chapter.wav")
    add_to_queue(pid, cid)
    assert get_chapter(cid)["audio_status"] == "processing"
    _dispatch(lambda: TaskResult(status="failed", message="engine down"), pid, cid, old_wav)
    from app.db.queue import update_queue_item
    update_queue_item("job-1", "failed", chapter_scoped=False)
    from app.db.core import get_connection
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET audio_status = 'unprocessed' WHERE id = ?", (cid,))
        conn.commit()

    reconcile_project_audio(pid)

    row = get_chapter(cid)
    assert row["audio_status"] == "done"
    assert row["audio_file_path"] == "chapter.wav"
    assert old_wav.exists()
