"""A segment that fails for good is saved as failed, so the banner can still list it after the render ends."""
from __future__ import annotations

import uuid

import pytest

from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.orchestration.tasks.base import TaskResult


@pytest.fixture(autouse=True)
def _reset_semaphores(monkeypatch):
    from app.orchestration.scheduler import resources as _res  # noqa: PLC0415

    monkeypatch.setenv("ENGINE_CLASS_ADMISSION", "1")
    for sem in list(_res._engine_semaphores.values()):
        sem.reset()
    _res._global_cap_gate.reset()
    yield
    for sem in list(_res._engine_semaphores.values()):
        sem.reset()
    _res._global_cap_gate.reset()


def test_permanently_failed_segment_is_listed_after_the_job_ends():
    from app.domain.chapters.operations import get_script_view_payload  # noqa: PLC0415
    from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask  # noqa: PLC0415

    pid = create_project("Failed Persist")
    cid = create_chapter(pid, "Chapter 1", text_content="x")
    run = uuid.uuid4().hex[:8]
    texts = ["First line here.", "Second line here.", "Third line here."]
    rows = []
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        for order, text in enumerate(texts):
            sid = f"seg_{run}_{order}"
            conn.execute(
                """INSERT INTO chapter_segments (id, chapter_id, segment_order, text_content, character_id,
                   speaker_profile_name, audio_status) VALUES (?, ?, ?, ?, 'char_a', 'Voice A', 'unprocessed')""",
                (sid, cid, order, text),
            )
            rows.append({"id": sid, "character_id": "char_a", "speaker_profile_name": "narrator",
                         "character_speaker_profile_name": None, "text_content": text,
                         "segment_order": order, "audio_status": "unprocessed", "audio_file_path": None})
        conn.commit()

    def engine_edge(child):
        if child.segment_order == 1:
            return TaskResult(status="failed", message="XTTS synthesis did not produce an audio file.")
        return TaskResult(status="completed", output_path=f"/out/seg_{child.segment_order}.wav")

    task = ChapterSynthesisTask(
        task_id="chap-fail", engine_id="xtts", chapter_id=cid, project_id=pid,
        output_path="/tmp/chap-fail.wav", script=rows, max_concurrent_workers=1,
        bridge_call=engine_edge, stitch_fn=lambda paths: None,
    )
    assert task.run().status == "failed"

    with get_connection() as conn:
        status = {r["id"]: r["audio_status"] for r in conn.execute(
            "SELECT id, audio_status FROM chapter_segments WHERE chapter_id = ?", (cid,))}
    assert status[f"seg_{run}_1"] == "failed"
    assert status[f"seg_{run}_0"] != "failed"

    spans = {s["id"]: s["status"] for s in get_script_view_payload(cid)["spans"]}
    assert spans[f"seg_{run}_1"] == "failed"
