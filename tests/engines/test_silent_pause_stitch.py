"""#485: a silent pause stitches in the format of the spoken lines around it.

The stitch copies streams (``ffmpeg -f concat -c copy``) and the output takes
the first file's format. A silence written before any engine output existed
(parallel render, a chapter opening with "…", a non-24 kHz engine) used to
keep the 24 kHz mono fallback: first in the list it made every following line
play at the wrong speed, mid-list it shortened the pause. Real ffmpeg runs here.
"""
from __future__ import annotations

import math
import shutil
import struct
import subprocess
import wave
from pathlib import Path

import pytest

from app.domain.chunk_groups import SILENT_PAUSE_MS, write_silent_wav
from app.engines.audio_ops import stitch_segments

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def _tone(path: Path, *, rate: int, channels: int, seconds: float = 1.0) -> Path:
    frames = b"".join(
        struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / rate))) * channels
        for i in range(int(rate * seconds))
    )
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(frames)
    return path


def _probe(path: Path) -> tuple[int, int, float]:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels:format=duration",
         "-of", "default=noprint_wrappers=1", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    fields = dict(line.split("=", 1) for line in out.splitlines())
    return int(fields["sample_rate"]), int(fields["channels"]), float(fields["duration"])


def _stitch(tmp_path: Path, paths: list[Path]) -> Path:
    out = tmp_path / "chapter.wav"
    assert stitch_segments(tmp_path, paths, out, lambda _l: None, lambda: False) == 0
    return out


def test_xtts_format_silence_concats_into_one_wav(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    a = _tone(seg / "a.wav", rate=24000, channels=1)
    silence = write_silent_wav(seg / "s.wav")
    b = _tone(seg / "b.wav", rate=24000, channels=1)

    rate, channels, duration = _probe(_stitch(tmp_path, [a, silence, b]))

    assert (rate, channels) == (24000, 1)
    assert duration == pytest.approx(2 + SILENT_PAUSE_MS / 1000, abs=0.01)


def test_silence_written_first_takes_the_spoken_format_at_stitch(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    silence = write_silent_wav(seg / "s.wav")  # no sibling yet: the 24 kHz mono guess
    a = _tone(seg / "a.wav", rate=44100, channels=2)
    b = _tone(seg / "b.wav", rate=44100, channels=2)

    rate, channels, duration = _probe(_stitch(tmp_path, [silence, a, b]))

    assert (rate, channels) == (44100, 2)
    assert duration == pytest.approx(2 + SILENT_PAUSE_MS / 1000, abs=0.01)


def test_mid_chapter_silence_keeps_its_length(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    silence = write_silent_wav(seg / "s.wav")
    a = _tone(seg / "a.wav", rate=44100, channels=2)

    _, _, duration = _probe(_stitch(tmp_path, [a, silence]))

    assert duration == pytest.approx(1 + SILENT_PAUSE_MS / 1000, abs=0.01)


def test_spoken_segments_are_never_rewritten(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    a = _tone(seg / "a.wav", rate=44100, channels=2)
    b = _tone(seg / "b.wav", rate=24000, channels=1, seconds=0.5)
    before = b.read_bytes()

    _stitch(tmp_path, [a, b])

    assert b.read_bytes() == before


def _frames(path: Path) -> int:
    with wave.open(str(path), "rb") as wav:
        return wav.getnframes()


def test_mixed_rate_chapter_keeps_every_segment_at_its_real_length(tmp_path):
    """#607: a 22050 Hz ElevenLabs line copied into a 24000 Hz chapter played ~9% fast."""
    seg = tmp_path / "segments"
    seg.mkdir()
    xtts_a = _tone(seg / "a.wav", rate=24000, channels=1, seconds=1.0)
    eleven = _tone(seg / "b.wav", rate=22050, channels=1, seconds=1.5)
    xtts_c = _tone(seg / "c.wav", rate=24000, channels=1, seconds=0.5)

    sources = {p: p.read_bytes() for p in (xtts_a, eleven, xtts_c)}

    out = _stitch(tmp_path, [xtts_a, eleven, xtts_c])
    rate, channels, _ = _probe(out)

    assert all(p.read_bytes() == data for p, data in sources.items())  # resampled into temp copies only

    assert (rate, channels) == (24000, 1)
    expected_frames = 24000 * 1.0 + 24000 * 1.5 + 24000 * 0.5
    assert abs(_frames(out) - expected_frames) <= 1


def test_mixed_rate_target_is_the_most_common_rate(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    first = _tone(seg / "a.wav", rate=24000, channels=1, seconds=0.5)
    b = _tone(seg / "b.wav", rate=22050, channels=1, seconds=0.5)
    c = _tone(seg / "c.wav", rate=22050, channels=1, seconds=0.5)

    out = _stitch(tmp_path, [first, b, c])

    assert _probe(out)[:2] == (22050, 1)
    assert abs(_frames(out) - 22050 * 1.5) <= 1


def test_mixed_rate_silence_is_written_at_the_target(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    silence = write_silent_wav(seg / "s.wav")  # 24 kHz fallback guess, first in the list
    a = _tone(seg / "a.wav", rate=22050, channels=1, seconds=1.0)
    b = _tone(seg / "b.wav", rate=22050, channels=1, seconds=1.0)
    c = _tone(seg / "c.wav", rate=24000, channels=1, seconds=1.0)

    out = _stitch(tmp_path, [silence, a, b, c])

    with wave.open(str(silence), "rb") as wav:
        assert wav.getframerate() == 22050
    assert _probe(out)[:2] == (22050, 1)
    expected_frames = 22050 * (3 + SILENT_PAUSE_MS / 1000)
    assert abs(_frames(out) - expected_frames) <= 1


def test_same_rate_chapter_still_stream_copies(tmp_path, monkeypatch):
    seg = tmp_path / "segments"
    seg.mkdir()
    a = _tone(seg / "a.wav", rate=24000, channels=1)
    b = _tone(seg / "b.wav", rate=24000, channels=1)

    import app.engines.proc_utils as proc_utils

    commands: list[list[str]] = []
    real_run = proc_utils.run_cmd_stream

    def recording_run(cmd, on_output, cancel_check, env=None):
        commands.append([str(part) for part in cmd])
        return real_run(cmd, on_output, cancel_check, env=env)

    monkeypatch.setattr(proc_utils, "run_cmd_stream", recording_run)

    out = _stitch(tmp_path, [a, b])

    assert len(commands) == 1  # no per-segment resample step
    cmd = commands[0]
    assert cmd[cmd.index("-f") + 1] == "concat"
    assert cmd[cmd.index("-c") + 1] == "copy"
    assert "-ar" not in cmd and "-ac" not in cmd
    assert _frames(out) == 48000


def test_mixed_rate_tie_goes_to_the_higher_rate(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    a = _tone(seg / "a.wav", rate=22050, channels=1, seconds=1.0)
    b = _tone(seg / "b.wav", rate=24000, channels=1, seconds=1.0)

    out = _stitch(tmp_path, [a, b])

    assert _probe(out)[:2] == (24000, 1)
    assert abs(_frames(out) - 48000) <= 1


def _ffmpeg_tone(path: Path, *, rate: int, seconds: float, codec: str) -> Path:
    """A tone ffmpeg writes itself (float PCM: a header Python's wave module cannot read)."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=f=440:sample_rate={rate}:duration={seconds}",
         "-ac", "1", "-c:a", codec, str(path)],
        check=True,
    )
    return path


def test_unreadable_header_segment_is_resampled_too(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    floaty = _ffmpeg_tone(seg / "a.wav", rate=24000, seconds=1.0, codec="pcm_f32le")
    b = _tone(seg / "b.wav", rate=22050, channels=1, seconds=1.0)
    c = _tone(seg / "c.wav", rate=24000, channels=1, seconds=1.0)

    out = _stitch(tmp_path, [floaty, b, c])

    assert _probe(out)[:2] == (24000, 1)
    assert abs(_frames(out) - 72000) <= 1


def test_all_unreadable_mixed_rates_still_resample(tmp_path):
    seg = tmp_path / "segments"
    seg.mkdir()
    a = _ffmpeg_tone(seg / "a.wav", rate=24000, seconds=1.0, codec="pcm_f32le")
    b = _ffmpeg_tone(seg / "b.wav", rate=22050, seconds=1.0, codec="pcm_f32le")

    out = _stitch(tmp_path, [a, b])

    rate, _, duration = _probe(out)
    assert rate == 24000
    assert duration == pytest.approx(2.0, abs=1 / 24000)
