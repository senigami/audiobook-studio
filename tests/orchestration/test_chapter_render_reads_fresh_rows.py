"""#522: a chapter render renders the lines as they are when it starts, and
never calls changed lines current.

The engine edge (``_dispatch_segment``) and the audio stitcher are the only
fakes; the task, the script builder, the write-back guard and the stitch
check all run for real against the test database.
"""
from __future__ import annotations

import wave
from pathlib import Path
from unittest.mock import patch

import pytest

from app.db.chapters import create_chapter, get_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segment
from app.domain.chunk_groups import CHAPTER_CHANGED_MESSAGE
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


def _write_wav(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(24000)
        wav.writeframes(b"\x01\x00" * 2400)


def _fake_stitch(_chapter_dir, _paths, out_wav, _on_output, _cancel):
    _write_wav(Path(out_wav))
    return 0


def _chapter(text: str):
    pid = create_project("Fresh rows")
    cid = create_chapter(pid, "C", text_content=text)
    sync_chapter_segments(cid, text)
    return pid, cid


def _task(pid, cid, on_render):
    """A live chapter task whose engine edge calls ``on_render(sid, text)``."""
    from app.api.routers.generation_shared import _build_chapter_synthesis_task
    from app.core.config import get_chapter_dir
    from app.orchestration.tasks import segment_synthesis as ss

    task = _build_chapter_synthesis_task(
        task_id="job-fresh", engine_id="xtts", chapter_id=cid, project_id=pid,
        output_path=str(get_chapter_dir(pid, cid) / "chapter.wav"),
        active_profile="Narrator", text_content="", voice_ref=None, display_title="C",
        is_bake=False, safe_mode=False, make_mp3=False, synthesis_settings={},
    )
    orchestrator = type("Orch", (), {})()

    def dispatch(task, context):  # the engine edge
        entry = task.script_entry
        on_render(entry["ids"][0], entry["text"])
        _write_wav(Path(entry["save_path"]))
        return type("R", (), {"task_result": TaskResult(status="completed")})()

    orchestrator._dispatch_segment = dispatch
    task._bridge_call = ss.make_dispatch_segment_bridge_call(orchestrator)
    return task


def _run(task):
    with patch("tts_engines.tts_mixed.handler.stitch_segments", side_effect=_fake_stitch), \
         patch("tts_engines.tts_mixed.handler.get_audio_duration", return_value=1.0):
        return task.run()


def test_edit_made_while_queued_is_what_renders():
    """R1: the task stored the rows read at enqueue and rendered them."""
    pid, cid = _chapter("First line. Second line.")
    rendered: list[str] = []
    task = _task(pid, cid, lambda _sid, text: rendered.append(text))

    second = get_chapter_segments(cid)[-1]["id"]
    update_segment(second, text_content="Second line, fixed.")

    result = _run(task)

    assert result.status == "completed"
    assert any("fixed" in text for text in rendered)
    assert all(row["audio_status"] == "done" for row in get_chapter_segments(cid))
    assert get_chapter(cid)["audio_status"] == "done"


def test_line_edited_during_its_render_leaves_the_chapter_unfinished():
    """R1: the guard discarded the stale write-back, yet the child returned
    completed, the stitch marked every row done and the chapter went done
    with the old text in its audio."""
    pid, cid = _chapter("Only line here.")
    seg_id = get_chapter_segments(cid)[0]["id"]

    def edit_mid_render(_sid, _text):
        update_segment(seg_id, text_content="Only line, rewritten.")

    result = _run(_task(pid, cid, edit_mid_render))

    assert result.status == "failed"
    assert result.message == CHAPTER_CHANGED_MESSAGE
    assert get_chapter(cid)["audio_status"] != "done"
    with get_connection() as conn:
        row = conn.execute("SELECT audio_status FROM chapter_segments WHERE id = ?", (seg_id,)).fetchone()
    assert row["audio_status"] != "done"


def test_line_edited_after_its_write_back_blocks_the_stitch():
    """R1: a finished line edited while a later line renders was reset by the
    edit, then marked done again by the stitch, pointing at old audio."""
    pid, cid = _chapter("First line. Second line.")
    first, second = [row["id"] for row in get_chapter_segments(cid)]

    def edit_first_while_second_renders(sid, _text):
        if sid == second:
            update_segment(first, text_content="First line, rewritten.")

    result = _run(_task(pid, cid, edit_first_while_second_renders))

    assert result.status == "failed"
    assert result.message == CHAPTER_CHANGED_MESSAGE
    assert get_chapter(cid)["audio_status"] != "done"
    with get_connection() as conn:
        row = conn.execute("SELECT audio_status FROM chapter_segments WHERE id = ?", (first,)).fetchone()
    assert row["audio_status"] != "done"
