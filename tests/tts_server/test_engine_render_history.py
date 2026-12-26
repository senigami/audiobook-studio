"""Calibration reads each engine's own history, not a shared newest-100 window (#609)."""

from __future__ import annotations

import time
from unittest.mock import MagicMock

from app.db.performance import record_render_sample
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.tts_server.performance_settings import (
    engine_model_render_history,
    resolve_engine_settings_model,
)


def _record(engine: str, cps: float, completed_at: float) -> None:
    record_render_sample(
        engine=engine,
        tts_model=resolve_engine_settings_model(engine),
        chars=400,
        segment_count=1,
        duration_seconds=400 / cps,
        synthesis_duration_seconds=400 / cps,
        completed_at=completed_at,
    )


def test_engine_calibration_survives_a_long_render_on_another_engine():
    start = time.time() - 10_000
    for index in range(3):
        _record("elevenlabs", 80.0, start + index)
    # One long XTTS chapter: a row per line, all newer than the ElevenLabs rows.
    for index in range(150):
        _record("xtts", 20.0, start + 100 + index)

    history = engine_model_render_history("elevenlabs", resolve_engine_settings_model("elevenlabs"))
    assert [row["engine"] for row in history] == ["elevenlabs"] * 3

    cps, _overhead, _model = TaskOrchestrator(
        progress_service=MagicMock(), voice_bridge=MagicMock(),
    )._resolve_engine_calibration("elevenlabs")
    assert cps is not None and abs(cps - 80.0) < 0.5


def test_engine_history_keeps_only_the_requested_model():
    record_render_sample(
        engine="xtts", tts_model="other-model", chars=400, segment_count=1,
        duration_seconds=4.0, synthesis_duration_seconds=4.0,
    )
    _record("xtts", 20.0, time.time())

    model = resolve_engine_settings_model("xtts")
    history = engine_model_render_history("xtts", model)
    assert len(history) == 1
    assert history[0]["tts_model"] == model


def test_delegation_only_engine_has_no_history():
    record_render_sample(
        engine="mixed", chars=30, segment_count=1, duration_seconds=0.1,
        synthesis_duration_seconds=0.1,
    )
    assert engine_model_render_history("mixed", None) == []
