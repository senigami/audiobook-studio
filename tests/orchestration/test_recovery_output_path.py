"""A recovered segment-scoped or single-task row rebuilds with an output path.

``processing_queue`` stores no output path, so the rebuild derives one from the
chapter and project. Without it ``SynthesisTask.validate`` raises
"output_path is required" and the recovered job dies at submit.
"""

from __future__ import annotations

import pytest

from app.core.config import get_chapter_dir
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.queue import upsert_queue_row
from app.orchestration.scheduler.recovery import load_recoverable_task_contexts
from app.orchestration.tasks.synthesis import SynthesisTask


def _recovered(job_id: str):
    for ctx in load_recoverable_task_contexts():
        if ctx.task_id == job_id:
            return ctx
    pytest.fail(f"{job_id} was not returned by load_recoverable_task_contexts()")


def test_segment_scoped_row_rebuilds_with_a_valid_output_path(orchestrator):
    pid = create_project("P-recover-seg")
    cid = create_chapter(pid, "C-recover-seg", text_content="One. Two.")
    job_id = "job-recover-seg-1"
    upsert_queue_row(
        job_id, project_id=pid, chapter_id=cid, status="running", engine="mixed", segment_ids=["s1", "s2"]
    )

    task = orchestrator._reconstruct_task(_recovered(job_id))

    assert isinstance(task, SynthesisTask)
    task.validate()
    assert task.segment_ids == ["s1", "s2"]
    # Expected directory comes from the config helper, not from recovery code.
    assert task.output_path.startswith(str(get_chapter_dir(pid, cid)))
    assert task.output_path.endswith(".wav")


def test_split_part_row_gets_its_own_output_name(orchestrator):
    pid = create_project("P-recover-split")
    cid = create_chapter(pid, "C-recover-split", text_content="One. Two.")
    upsert_queue_row(
        "job-recover-split-2", project_id=pid, chapter_id=cid, status="queued", engine="mixed",
        segment_ids=["b"], split_part=2,
    )

    task = orchestrator._reconstruct_task(_recovered("job-recover-split-2"))

    assert task.output_path == str(get_chapter_dir(pid, cid) / "chapter_2.wav")


def test_voxtral_row_rebuilds_with_a_valid_task(orchestrator):
    pid = create_project("P-recover-vox")
    cid = create_chapter(pid, "C-recover-vox", text_content="One. Two.")
    job_id = "job-recover-vox-1"
    upsert_queue_row(job_id, project_id=pid, chapter_id=cid, status="queued", engine="voxtral")

    task = orchestrator._reconstruct_task(_recovered(job_id))

    assert task is not None
    task.validate()


def test_row_without_a_chapter_still_fails_validation_plainly(orchestrator):
    from app.orchestration.tasks.base import TaskContext

    ctx = TaskContext(task_id="job-no-chapter", task_type="synthesis", payload={"engine": "mixed", "segment_ids": ["x"]})
    task = orchestrator._reconstruct_task(ctx)

    # Nothing to derive a path from: the rebuild must not invent one.
    assert task is None or task.output_path == ""
