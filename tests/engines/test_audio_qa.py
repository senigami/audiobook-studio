"""Loudness measurement, the ACX checks, the cached sidecar and normalization.

ffmpeg is the boundary: it is replaced at ``subprocess.run`` everywhere except
the one marked real-ffmpeg test at the end.
"""
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from unittest.mock import patch

import pytest

from app.engines import audio_qa
from app.engines.audio_finishing import finish_chapters
from app.engines.audio_qa import (
    LOUDNESS_SIDECAR_VERSION,
    acx_status,
    ensure_loudness_sidecar,
    evaluate_acx,
    loudness_sidecar_path,
    measure_loudness,
    parse_loudness_output,
)
from app.orchestration.tasks.assembly import AssemblyTask

needs_ffmpeg = pytest.mark.skipif(
    not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg/ffprobe not installed"
)


def _ffmpeg_output(rms=-20.5, noise="-72.1", tp="-4.8", i="-20.1") -> str:
    return f"""Stream #0:0: Audio: pcm_s16le, 192000 Hz, mono
[Parsed_astats_0 @ 0x1] Overall
[Parsed_astats_0 @ 0x1] RMS level dB: {rms}
[Parsed_astats_0 @ 0x1] Noise floor dB: {noise}
[Parsed_loudnorm_1 @ 0x2]
{{
\t"input_i" : "{i}",
\t"input_tp" : "{tp}",
\t"input_lra" : "3.20",
\t"input_thresh" : "-30.50",
\t"output_i" : "-20.00",
\t"normalization_type" : "dynamic",
\t"target_offset" : "0.10"
}}
size=N/A time=00:00:06.50
"""


def _completed(stderr: str, returncode: int = 0):
    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout="", stderr=stderr)


def _measured(rms=-20.5, peak=-4.8, noise=-72.1) -> dict:
    return {"rms_db": rms, "true_peak_db": peak, "noise_floor_db": noise}


def _verdicts(measured) -> dict:
    result = evaluate_acx(measured)
    return {"overall": result["verdict"], **{c["id"]: c["verdict"] for c in result["checks"]}}


@pytest.mark.parametrize("rms,expected", [
    (-20.5, "pass"), (-22.0, "pass"), (-19.0, "pass"),
    (-23.0, "warn"), (-22.5, "warn"), (-18.0, "warn"), (-18.5, "warn"),
    (-23.01, "fail"), (-17.99, "fail"), (-30.0, "fail"),
])
def test_rms_is_checked_against_minus_23_to_minus_18(rms, expected):
    assert _verdicts(_measured(rms=rms))["rms"] == expected


@pytest.mark.parametrize("peak,expected", [(-6.0, "pass"), (-4.0, "pass"), (-3.5, "warn"), (-3.0, "warn"), (-2.99, "fail"), (0.0, "fail")])
def test_true_peak_is_checked_against_minus_3(peak, expected):
    assert _verdicts(_measured(peak=peak))["peak"] == expected


@pytest.mark.parametrize("noise,expected", [(-120.0, "pass"), (-61.0, "pass"), (-60.5, "warn"), (-60.0, "warn"), (-59.99, "fail")])
def test_noise_floor_is_checked_against_minus_60(noise, expected):
    assert _verdicts(_measured(noise=noise))["noise_floor"] == expected


def test_the_overall_verdict_is_the_worst_check_and_each_check_names_its_limits():
    assert _verdicts(_measured())["overall"] == "pass"
    assert _verdicts(_measured(peak=-3.2))["overall"] == "warn"
    assert _verdicts(_measured(peak=-3.2, noise=-40.0))["overall"] == "fail"
    rms = evaluate_acx(_measured())["checks"][0]
    assert (rms["value"], rms["min"], rms["max"]) == (-20.5, -23.0, -18.0)


def test_measurements_are_read_from_ffmpegs_output():
    assert parse_loudness_output(_ffmpeg_output()) == {
        "rms_db": -20.5, "noise_floor_db": -72.1, "true_peak_db": -4.8, "integrated_lufs": -20.1,
        "loudness_range": 3.2, "threshold_lufs": -30.5, "target_offset": 0.1,
    }


def test_digital_silence_reads_as_the_floor_not_infinity():
    assert parse_loudness_output(_ffmpeg_output(noise="-inf"))["noise_floor_db"] == -120.0


@pytest.mark.parametrize("stderr", ["", "no json here", '{ "input_i" : "abc", "input_tp" : "-1" }', _ffmpeg_output().replace("RMS level dB", "RMS")])
def test_output_with_a_missing_or_unreadable_value_is_no_measurement(stderr):
    assert parse_loudness_output(stderr) is None


def test_a_timeout_a_missing_ffmpeg_and_a_failed_run_all_measure_nothing(tmp_path):
    wav = tmp_path / "c.wav"
    wav.write_bytes(b"RIFF")
    with patch("subprocess.run", side_effect=subprocess.TimeoutExpired(cmd="ffmpeg", timeout=1)):
        assert measure_loudness(wav) is None
    with patch("subprocess.run", side_effect=FileNotFoundError("ffmpeg")):
        assert measure_loudness(wav) is None
    with patch("subprocess.run", return_value=_completed(_ffmpeg_output(), returncode=1)):
        assert measure_loudness(wav) is None


def test_the_sidecar_is_written_once_and_reused_until_the_audio_changes(tmp_path):
    wav = tmp_path / "chapter.wav"
    wav.write_bytes(b"RIFF1234")
    with patch("subprocess.run", return_value=_completed(_ffmpeg_output())) as run:
        first = ensure_loudness_sidecar(wav)
        again = ensure_loudness_sidecar(wav)
    assert run.call_count == 1
    assert first == again == json.loads(loudness_sidecar_path(wav).read_text())
    assert first["version"] == LOUDNESS_SIDECAR_VERSION
    assert acx_status(wav) == "pass"

    wav.write_bytes(b"RIFF-a-new-render")
    assert acx_status(wav) == "unknown"
    with patch("subprocess.run", return_value=_completed(_ffmpeg_output(rms=-30.0))) as run:
        assert ensure_loudness_sidecar(wav)["measured"]["rms_db"] == -30.0
    assert run.call_count == 1
    assert acx_status(wav) == "fail"


def test_a_sidecar_from_another_version_or_a_corrupt_one_is_stale(tmp_path):
    wav = tmp_path / "chapter.wav"
    wav.write_bytes(b"RIFF1234")
    with patch("subprocess.run", return_value=_completed(_ffmpeg_output())):
        sidecar = ensure_loudness_sidecar(wav)
    path = loudness_sidecar_path(wav)
    path.write_text(json.dumps({**sidecar, "version": LOUDNESS_SIDECAR_VERSION + 1}))
    assert acx_status(wav) == "unknown"
    path.write_text("[not a sidecar")
    assert acx_status(wav) == "unknown"
    path.write_text(json.dumps({**sidecar, "measured": {"rms_db": -20.0}}))
    assert acx_status(wav) == "unknown"


def test_no_sidecar_is_written_when_the_measurement_fails_or_the_audio_is_gone(tmp_path):
    wav = tmp_path / "chapter.wav"
    wav.write_bytes(b"RIFF")
    with patch("subprocess.run", return_value=_completed("garbage")):
        assert ensure_loudness_sidecar(wav) is None
    assert not loudness_sidecar_path(wav).exists()
    assert ensure_loudness_sidecar(tmp_path / "gone.wav") is None
    assert acx_status(tmp_path / "gone.wav") == "unknown"


def test_task_keeps_normalize_through_describe_and_rebuild_and_defaults_off(tmp_path):
    task = AssemblyTask(task_id="t1", output_path=tmp_path / "b.m4b", book_title="B", normalize_loudness=True)
    assert AssemblyTask.from_task_context(task.describe()).normalize_loudness is True
    assert AssemblyTask(task_id="t2", output_path=tmp_path / "b.m4b", book_title="B").normalize_loudness is False


def test_with_normalize_off_the_assembly_reads_the_rendered_file_itself(tmp_path):
    source = tmp_path / "chapter.wav"
    source.write_bytes(b"RIFF")
    chapters = [{"filename": str(source), "title": "One"}]
    with patch.object(audio_qa, "normalize_chapter_wav") as normalize:
        out = finish_chapters(chapters, tmp_path, on_output=lambda _l: None, cancel_check=lambda: False)
    normalize.assert_not_called()
    assert out == chapters


def test_a_failed_normalize_stops_the_run(tmp_path):
    source = tmp_path / "chapter.wav"
    source.write_bytes(b"RIFF")
    with patch("subprocess.run", return_value=_completed("garbage")):
        out = finish_chapters(
            [{"filename": str(source), "title": "One"}], tmp_path,
            normalize_loudness=True, on_output=lambda _l: None, cancel_check=lambda: False,
        )
    assert out is None


@needs_ffmpeg
def test_real_ffmpeg_quiet_audio_fails_acx_then_normalizes_into_the_window(tmp_path):
    source = tmp_path / "src" / "chapter.wav"
    source.parent.mkdir()
    # A quiet voice-band tone: far below the ACX loudness floor.
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=6",
         "-af", "volume=-24dB", "-ar", "24000", str(source)],
        check=True, timeout=30,
    )
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    assert evaluate_acx(measure_loudness(source))["checks"][0]["verdict"] == "fail"

    work = tmp_path / "work"
    work.mkdir()
    out = finish_chapters(
        [{"filename": str(source), "title": "One"}], work,
        normalize_loudness=True, on_output=lambda _l: None, cancel_check=lambda: False,
    )

    normalized = Path(out[0]["filename"])
    result = evaluate_acx(measure_loudness(normalized))
    checks = {c["id"]: c for c in result["checks"]}
    assert checks["rms"]["verdict"] in ("pass", "warn"), checks["rms"]
    assert checks["peak"]["verdict"] in ("pass", "warn"), checks["peak"]
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", str(normalized)],
        check=True, capture_output=True, text=True, timeout=30,
    )
    assert probe.stdout.strip() == "24000"


@needs_ffmpeg
@pytest.mark.parametrize("sound, seconds", [("anullsrc=r=24000:cl=mono", "2"), ("sine=frequency=220", "0.2")])
@pytest.mark.parametrize("trim", ["off", "medium"])
def test_real_ffmpeg_a_chapter_with_no_loudness_is_left_as_it_is(tmp_path, sound, seconds, trim):
    source = tmp_path / "chapter.wav"
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", sound, "-t", seconds, "-ar", "24000", str(source)],
        check=True, timeout=30,
    )
    work = tmp_path / "work"
    work.mkdir()

    out = finish_chapters(
        [{"filename": str(source), "title": "One"}], work, silence_trim=trim,
        normalize_loudness=True, on_output=lambda _l: None, cancel_check=lambda: False,
    )

    assert out is not None
    result = Path(out[0]["filename"])
    assert result.parent == work
    if trim == "off":
        assert result.read_bytes() == source.read_bytes()
