"""A chapter render sends each group's own voice profile settings to the engine.

A single segment generate (the mixed handler) reads the group profile's settings,
including its stock voice id (``voice_asset_id``). The chapter fan-out sent only
the chapter default profile and no voice settings, so a stock-voice engine
refused the batch request while the same line rendered fine on its own.
"""
from __future__ import annotations

import json

import pytest

from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments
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


def _stock_voice_profile(voices_root, voice_name: str, voice_asset_id: str) -> None:
    root = voices_root / voice_name
    root.mkdir(parents=True)
    (root / "voice.json").write_text(json.dumps({"version": 2, "name": voice_name}))
    variant = root / "Default"
    variant.mkdir()
    (variant / "profile.json").write_text(json.dumps({
        "variant_name": "Default",
        "engine": "voxtral",
        "voice_asset_id": voice_asset_id,
    }))


def test_chapter_render_sends_the_group_profiles_stock_voice_id(tmp_path, monkeypatch, installed_cloud_engine):
    from app.core import config  # noqa: PLC0415
    from app.orchestration.tasks import segment_synthesis as ss  # noqa: PLC0415
    from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask  # noqa: PLC0415

    voices_root = tmp_path / "voices"
    voices_root.mkdir()
    monkeypatch.setattr(config, "VOICES_DIR", voices_root)
    monkeypatch.setattr("app.core.config.get_chapter_dir", lambda *_a, **_k: tmp_path)
    _stock_voice_profile(voices_root, "Stock Narrator", "voice_abc123")

    cid = create_chapter(create_project("Stock Voice Batch"), "C", text_content="x")
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        conn.execute(
            """INSERT INTO chapter_segments (id, chapter_id, segment_order, text_content, character_id,
               speaker_profile_name, audio_status) VALUES ('stock-voice-s0', ?, 0, 'A stock voice line.', NULL,
               'Stock Narrator', 'unprocessed')""",
            (cid,),
        )
        conn.commit()
    rows = get_chapter_segments(cid)

    sent: list[dict] = []
    orchestrator = type("Orch", (), {})()

    def dispatch(task, context):  # the engine edge: capture the request the bridge would send
        sent.append(task.to_bridge_request())
        return type("R", (), {"task_result": TaskResult(status="failed", message="stop here")})()

    orchestrator._dispatch_segment = dispatch
    # The chapter default is some other voice: the group's own profile must win.
    task = ChapterSynthesisTask(
        task_id="chap-stock", engine_id="voxtral", chapter_id=cid, project_id="p",
        output_path=str(tmp_path / "out.wav"), script=rows, max_concurrent_workers=1,
        voice_profile_id="Chapter Default", stitch_fn=lambda paths: None,
    )
    task._bridge_call = ss.make_dispatch_segment_bridge_call(orchestrator)

    task.run()

    assert sent, "the stock-voice group never reached the engine"
    request = sent[0]
    assert request["engine_id"] == "voxtral"
    assert request["voice_asset_id"] == "voice_abc123"
    assert request["voice_profile_id"] == "Stock Narrator"
