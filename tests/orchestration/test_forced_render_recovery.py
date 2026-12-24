"""#591: a forced whole-chapter render stays forced after a restart."""
from __future__ import annotations

import time
import wave
from unittest.mock import MagicMock, patch

from app.core.config import get_chapter_dir
from app.db import get_connection
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, sync_chapter_segments
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.tasks.base import TaskContext

TEXT = "Alpha segment. Bravo segment. Charlie segment. Delta segment."


def _finished_chapter(started_at: float) -> tuple[str, str, list[dict]]:
    """Four valid lines: 0 and 2 rendered before the forced job started, 1 and 3 after."""
    project_id = create_project("Forced")
    chapter_id = create_chapter(project_id, "Chapter", TEXT)
    sync_chapter_segments(chapter_id, TEXT)
    segments = get_chapter_segments(chapter_id)
    assert len(segments) == 4
    seg_dir = get_chapter_dir(project_id, chapter_id) / "segments"
    seg_dir.mkdir(parents=True, exist_ok=True)
    with get_connection() as conn:
        for index, seg in enumerate(segments):
            wav_path = seg_dir / f"{seg['id']}.wav"
            with wave.open(str(wav_path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(8000)
                wf.writeframes(b"\x00\x00" * 800)
            rendered_at = started_at - 100 if index % 2 == 0 else started_at + 10
            # One character per line, so no two lines share a group.
            conn.execute(
                "UPDATE chapter_segments SET character_id = ?, audio_status = 'done', "
                "audio_file_path = ?, audio_generated_at = ? WHERE id = ?",
                (f"char-{index}", wav_path.name, rendered_at, seg["id"]),
            )
        conn.commit()
    return project_id, chapter_id, get_chapter_segments(chapter_id)


def _recovered_children(project_id: str, chapter_id: str, *, force: int, started_at: float) -> set[str]:
    context = TaskContext(
        task_id="recovered-forced-job",
        task_type="synthesis",
        project_id=project_id,
        chapter_id=chapter_id,
        payload={
            "id": "recovered-forced-job",
            "engine": "xtts",
            "project_id": project_id,
            "chapter_id": chapter_id,
            # As the queue row stores it (migration 4).
            "force_rerender": force,
            "started_at": started_at,
            "_recovered": True,
        },
    )
    orchestrator = TaskOrchestrator(progress_service=MagicMock(), voice_bridge=MagicMock())
    with patch("app.engines.behavior.uses_segment_orchestration", return_value=True):
        task = orchestrator._reconstruct_chapter_task_from_context(context)
    assert task is not None
    # The rows are read again when the render starts; fan out from those.
    task.script = task._script_loader()
    children, _skipped = task._fan_out_chapter()
    return {child.group["segments"][0]["id"] for child in children}


def test_recovered_forced_render_renders_the_lines_it_had_not_reached():
    """R1: before the fix the rebuild ignored the flag, so every valid line was
    kept and the forced render finished without rendering anything again."""
    started_at = time.time()
    project_id, chapter_id, segments = _finished_chapter(started_at)

    rendered = _recovered_children(project_id, chapter_id, force=1, started_at=started_at)

    # Lines 1 and 3 were already rendered by this forced job: kept.
    assert rendered == {segments[0]["id"], segments[2]["id"]}


def test_recovered_normal_render_keeps_every_valid_line():
    started_at = time.time()
    project_id, chapter_id, _segments = _finished_chapter(started_at)

    assert _recovered_children(project_id, chapter_id, force=0, started_at=started_at) == set()
