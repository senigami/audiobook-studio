"""A finished chapter render gets its loudness measured and cached, best-effort.

The hook sits beside the peaks one at the orchestrator's completion point.
``measure_loudness`` (the ffmpeg boundary in ``app.engines.audio_qa``) is
replaced; the hook itself is the unit under test.
"""
from unittest.mock import patch

import pytest

from app.orchestration.tasks.base import TaskResult
from tests.orchestration.test_peaks_emission_on_finalize import (
    _make_chapter_synthesis_task,
    _submit_with_admitted_resources,
)

MEASURED = {
    "rms_db": -20.5, "noise_floor_db": -72.1, "true_peak_db": -4.8, "integrated_lufs": -20.1,
    "loudness_range": 3.2, "threshold_lufs": -30.5, "target_offset": 0.1,
}


@pytest.fixture
def chapter_wav(tmp_path):
    wav_path = tmp_path / "chapter.wav"
    wav_path.write_bytes(b"RIFF....fake chapter wav data")
    return wav_path


def _last_status(progress_service) -> str:
    return [c.kwargs["status"] for c in progress_service.publish.call_args_list][-1]


def test_completed_chapter_render_writes_the_loudness_sidecar(orchestrator, progress_service, chapter_wav):
    progress_service.reconcile.return_value = {"artifact_state": "missing", "can_reuse": False}
    task = _make_chapter_synthesis_task(wav_path=chapter_wav)

    with patch("app.engines.audio_qa.measure_loudness", return_value=dict(MEASURED)) as measure:
        _submit_with_admitted_resources(orchestrator, task)

    assert measure.call_count == 1
    assert chapter_wav.with_suffix(".loudness.json").exists()
    assert _last_status(progress_service) == "done"


@pytest.mark.parametrize("outcome", [{"return_value": None}, {"side_effect": RuntimeError("ffmpeg blew up")}])
def test_a_failed_measurement_never_changes_the_render_result(orchestrator, progress_service, chapter_wav, outcome):
    progress_service.reconcile.return_value = {"artifact_state": "missing", "can_reuse": False}
    task = _make_chapter_synthesis_task(wav_path=chapter_wav)

    with patch("app.engines.audio_qa.measure_loudness", **outcome):
        task_id = _submit_with_admitted_resources(orchestrator, task)

    assert task_id == "t-chap"
    assert _last_status(progress_service) == "done"
    assert not chapter_wav.with_suffix(".loudness.json").exists()


def test_a_line_render_and_a_failed_render_are_not_measured(orchestrator, progress_service, chapter_wav):
    progress_service.reconcile.return_value = {"artifact_state": "missing", "can_reuse": False}
    line_job = _make_chapter_synthesis_task(wav_path=chapter_wav, scope="job", segment_ids=["s1"])
    failed = _make_chapter_synthesis_task(wav_path=chapter_wav)
    failed.run.return_value = TaskResult(status="failed", message="engine crashed")

    with patch("app.engines.audio_qa.measure_loudness", return_value=dict(MEASURED)) as measure:
        _submit_with_admitted_resources(orchestrator, line_job)
        _submit_with_admitted_resources(orchestrator, failed)

    assert measure.call_count == 0
    assert not chapter_wav.with_suffix(".loudness.json").exists()
