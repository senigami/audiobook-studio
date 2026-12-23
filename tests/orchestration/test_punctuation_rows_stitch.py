"""A chapter holding punctuation-only rows renders them as silence and stitches them in order."""
from __future__ import annotations

import wave

import pytest

from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, segment_text_hash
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


def test_punctuation_rows_become_silence_never_reach_the_engine_and_stitch_in_order(tmp_path, monkeypatch):
    from app.orchestration.tasks import segment_synthesis as ss  # noqa: PLC0415
    from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask  # noqa: PLC0415

    monkeypatch.setattr("app.core.config.get_chapter_dir", lambda *_a, **_k: tmp_path)
    texts = ["Hello there.", "\u2026\r\n\r\n", "Second line.", "\u2022\t\r\n\r\n", "The end."]
    cid = create_chapter(create_project("Punct Stitch"), "C", text_content="x")
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        for order, text in enumerate(texts):
            conn.execute(
                """INSERT INTO chapter_segments (id, chapter_id, segment_order, text_content, text_hash, character_id,
                   speaker_profile_name, audio_status) VALUES (?, ?, ?, ?, ?, 'char_a', 'Voice A', 'unprocessed')""",
                (f"s{order}", cid, order, text, segment_text_hash(text)),
            )
        conn.commit()
    rows = get_chapter_segments(cid)
    orchestrator = type("Orch", (), {})()
    sent_to_engine: list[str] = []

    def dispatch(task, context):  # the engine edge: only speakable groups ever arrive
        sid = task.group["segments"][0]["id"]
        sent_to_engine.append(sid)
        path = tmp_path / "segments" / f"{sid}.wav"
        path.parent.mkdir(exist_ok=True)
        with wave.open(str(path), "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(24000)
            wav.writeframes(b"\x01\x00" * 2400)
        return type("R", (), {"task_result": TaskResult(status="completed", output_path=str(path))})()

    orchestrator._dispatch_segment = dispatch
    stitched: list[list[str]] = []
    task = ChapterSynthesisTask(
        task_id="chap-punct", engine_id="xtts", chapter_id=cid, project_id="p",
        output_path=str(tmp_path / "out.wav"), script=rows, max_concurrent_workers=1,
        stitch_fn=lambda paths: stitched.append(paths),
    )
    task._bridge_call = ss.make_dispatch_segment_bridge_call(orchestrator)
    task._stitch_fn = lambda paths: stitched.append(paths)

    assert task.run().status == "completed"

    ids = [r["id"] for r in rows]
    assert sorted(sent_to_engine) == [ids[0], ids[2], ids[4]]
    assert stitched == [[str(tmp_path / "segments" / f"{i}.wav") for i in ids]]
    silent = tmp_path / "segments" / f"{ids[1]}.wav"
    with wave.open(str(silent), "rb") as wav:
        assert wav.getnframes() / wav.getframerate() == pytest.approx(0.65)
    with get_connection() as conn:
        status = {r["id"]: r["audio_status"] for r in conn.execute("SELECT id, audio_status FROM chapter_segments WHERE chapter_id = ?", (cid,))}
    assert status[ids[1]] == status[ids[3]] == "done"
