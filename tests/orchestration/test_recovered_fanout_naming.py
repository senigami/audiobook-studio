"""#396: a recovered chapter fan-out names its WAV the way a live enqueue does.

Three call sites used to build the name separately (live enqueue, recovered
queue row, recovered fan-out), and the fan-out one fell back to
``<chapter_id>.wav``. They now share ``app.utils.chapter_files``.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.config import get_chapter_dir
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.queue import upsert_queue_row
from app.orchestration.scheduler.recovery import load_recoverable_task_contexts
from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask
from app.utils.chapter_files import chapter_text_filename, chapter_wav_filename


def _recovered(job_id: str):
    for ctx in load_recoverable_task_contexts():
        if ctx.task_id == job_id:
            return ctx
    pytest.fail(f"{job_id} was not returned by load_recoverable_task_contexts()")


def test_helper_names_match_the_live_route_convention():
    assert chapter_text_filename(0) == "chapter.txt"
    assert chapter_text_filename(3) == "chapter_3.txt"
    assert chapter_wav_filename(0) == "chapter.wav"
    assert chapter_wav_filename(3) == "chapter_3.wav"
    assert chapter_wav_filename("junk") == "chapter.wav"
    assert chapter_wav_filename(None) == "chapter.wav"


@pytest.mark.parametrize("split_part", [0, 2])
def test_recovered_fanout_output_matches_live_naming(orchestrator, split_part):
    """R1 revert-check: the old fan-out fallback produced ``<chapter_id>.wav``."""
    pid = create_project(f"P-fanout-name-{split_part}")
    cid = create_chapter(pid, f"C-fanout-name-{split_part}", text_content="One. Two.")
    job_id = f"job-fanout-name-{split_part}"
    upsert_queue_row(
        job_id, project_id=pid, chapter_id=cid, status="running", engine="xtts", split_part=split_part
    )

    task = orchestrator._reconstruct_task(_recovered(job_id))

    assert isinstance(task, ChapterSynthesisTask)
    # What a live enqueue stores as Job.chapter_file; its stem names the render.
    live_chapter_file = "chapter.txt" if split_part == 0 else f"chapter_{split_part}.txt"
    expected = get_chapter_dir(pid, cid) / f"{Path(live_chapter_file).stem}.wav"
    assert task.output_path == str(expected)
    assert chapter_text_filename(split_part) == live_chapter_file
