"""Audio processing operations for engine execution."""

from __future__ import annotations

import array
import json
import logging
import math
import os
import subprocess
from pathlib import Path
from typing import Any, Callable

from app.core.config import MP3_QUALITY
from app.utils.subprocess_utils import probe_audio_duration, probe_audio_stream_info

logger = logging.getLogger(__name__)


def wav_to_mp3(
    in_wav: Path,
    out_mp3: Path,
    on_output: Callable[[str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> int:
    """Convert WAV to MP3 using FFmpeg.

    Thin wrapper over :func:`studio_plugin_sdk.audio.wav_to_mp3` (the
    mechanism): injects the app's MP3_QUALITY policy and the app-resolved
    runner (so patches of ``app.engines.proc_utils.run_cmd_stream`` still
    intercept the ffmpeg call). Public signature unchanged.
    """
    from studio_plugin_sdk import audio as sdk_audio

    from .proc_utils import run_cmd_stream
    return sdk_audio.wav_to_mp3(
        in_wav,
        out_mp3,
        quality=MP3_QUALITY,
        on_output=on_output,
        cancel_check=cancel_check,
        runner=run_cmd_stream,
    )


def convert_to_wav(in_file: Path, out_wav: Path) -> int:
    """Converts any audio file to a standard 22050Hz mono WAV (best for voice references)."""
    cmd = ["ffmpeg", "-y", "-i", str(in_file), "-ar", "22050", "-ac", "1", str(out_wav)]
    try:
        return subprocess.run(cmd, check=False, timeout=300).returncode
    except subprocess.TimeoutExpired:
        # A wedged ffmpeg on malformed/hostile input must never hang the caller
        # forever (BP-2). Surface a clean failure (non-zero rc) rather than an
        # unhandled exception, matching this function's -> int failure contract.
        logger.warning("convert_to_wav: ffmpeg timed out after 300s converting %s -> %s", in_file, out_wav)
        return 1


def get_audio_duration(file_path: Path) -> float:
    """Uses ffprobe to get the duration of an audio file in seconds."""
    try:
        return probe_audio_duration(file_path)
    except Exception:
        return 0.0


def finalize_sample_artifact(
    wav_path: Path,
    *,
    on_output: Callable[[str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> Path:
    """Convert a voice-sample WAV to MP3, delete the WAV on success, return the MP3 path.

    On conversion failure (nonzero return code or missing output), the WAV is kept and
    its path is returned so callers can still serve the preview.
    """
    import logging

    logger = logging.getLogger(__name__)

    mp3_path = wav_path.with_suffix(".mp3")
    try:
        rc = wav_to_mp3(wav_path, mp3_path, on_output=on_output, cancel_check=cancel_check)
    except Exception as exc:
        logger.warning("finalize_sample_artifact: wav_to_mp3 raised %s — keeping WAV %s", exc, wav_path)
        return wav_path

    if rc != 0 or not mp3_path.exists():
        logger.warning(
            "finalize_sample_artifact: conversion returned rc=%s, mp3_exists=%s — keeping WAV %s",
            rc,
            mp3_path.exists(),
            wav_path,
        )
        return wav_path

    try:
        wav_path.unlink()
    except OSError as exc:
        logger.warning("finalize_sample_artifact: could not delete WAV %s: %s", wav_path, exc)

    return mp3_path


def stitch_segments(
    pdir: Path,
    segment_wavs: list[Path],
    output_path: Path,
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
) -> int:
    """Concatenates multiple segments into one final file.

    Segments that already share one format are stream-copied (``-c copy``).
    A chapter whose segments differ (a Mixed chapter: XTTS writes 24000 Hz,
    ElevenLabs 22050 Hz) has each odd segment resampled to one target first:
    the concat demuxer stamps every packet with the first file's rate, so
    copying, or even re-encoding the concat output, plays the others at the
    wrong speed.
    """
    import tempfile  # noqa: PLC0415

    from app.engines.audiobook_utils import _create_temp_manifest

    if not segment_wavs:
        on_output("No segments to stitch.\n")
        return 1

    formats = {path: _segment_format(path) for path in segment_wavs}
    target = conform_silent_segments(segment_wavs, formats)
    if target is not None and target[1] == 0 and any(fmt not in (None, target) for fmt in formats.values()):
        # Unknown width (no readable header) and something to resample: settle on 16-bit for every file.
        target = (target[0], 2, target[2])
    stitch_paths = list(segment_wavs)

    with tempfile.TemporaryDirectory(prefix=f"{output_path.stem}_conform_", ignore_cleanup_errors=True) as conform_dir:
        if target is not None:
            for index, path in enumerate(segment_wavs):
                fmt = formats[path]
                if fmt is None or fmt == target:
                    continue  # unprobeable files go to the concat as before
                if cancel_check():
                    return 1
                conformed = Path(conform_dir) / f"{index:05d}.wav"
                rc = _conform_segment(path, conformed, target, on_output, cancel_check)
                if rc != 0:
                    return rc
                stitch_paths[index] = conformed

        list_file = _create_temp_manifest(f"{output_path.stem}_", ".list.txt")
        try:
            with open(list_file, "w") as lf:
                for sw in stitch_paths:
                    lf.write(_ffmpeg_concat_entry(sw))

            # Every entry now shares one format, so the concat copies streams.
            cmd = [
                "ffmpeg",
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(list_file),
                "-c",
                "copy",
                str(output_path),
            ]
            from .proc_utils import run_cmd_stream
            return run_cmd_stream(cmd, on_output, cancel_check)
        finally:
            if list_file.exists():
                list_file.unlink()


_PCM_CODEC_BY_WIDTH = {1: "pcm_u8", 2: "pcm_s16le", 3: "pcm_s24le", 4: "pcm_s32le"}


def _segment_format(path: Path) -> tuple[int, int, int] | None:
    """Channels, sample width (bytes) and rate of a segment; None when unknown.

    Reads the WAV header. A file the ``wave`` module cannot read (float PCM,
    an extensible header) falls back to ffprobe's rate and channels with width
    0 (unknown), so it is resampled whenever the chapter needs resampling.
    """
    fmt = _wav_format(path)
    if fmt is not None:
        return fmt[0], fmt[1], fmt[2]
    try:
        rate, channels = probe_audio_stream_info(path)
    except (OSError, subprocess.SubprocessError, ValueError):
        return None
    return (channels, 0, rate) if rate > 0 else None


def _stitch_target(formats: list[tuple[int, int, int]]) -> tuple[int, int, int] | None:
    """The one format a chapter stitches at: channels, sample width, rate.

    Rate: the most common one (ties go to the higher rate). Channels: the shared
    count, else the most (so mono only when every segment is mono). Width: the
    shared width, 0 when no width is known, else 16-bit.
    """
    rates = [rate for _, _, rate in formats if rate > 0]
    if not rates:
        return None
    rate = max(set(rates), key=lambda r: (rates.count(r), r))
    channels_seen = {channels for channels, _, _ in formats if channels > 0}
    channels = max(channels_seen) if channels_seen else 1
    widths = {width for _, width, _ in formats}
    width = widths.pop() if len(widths) == 1 else 2
    return channels, width, rate


def _conform_segment(
    src: Path,
    dst: Path,
    target: tuple[int, int, int],
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
) -> int:
    """Resample one segment to the stitch target into ``dst`` (the source is never touched)."""
    from .proc_utils import run_cmd_stream  # noqa: PLC0415

    channels, width, rate = target
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src),
        "-ar",
        str(rate),
        "-ac",
        str(channels),
        "-c:a",
        _PCM_CODEC_BY_WIDTH.get(width, "pcm_s16le"),
        str(dst),
    ]
    return run_cmd_stream(cmd, on_output, cancel_check)


# A silent pause is never longer than this; longer all-zero files are left alone.
_MAX_SILENT_PAUSE_SECONDS = 2.0


def write_zero_wav(path: Path, *, channels: int, sample_width: int, rate: int, duration_ms: int) -> Path:
    """Write a PCM WAV of silence in the given format, atomically (tmp then replace)."""
    import wave  # noqa: PLC0415

    frames = int(rate * duration_ms / 1000)
    zero = b"\x80" if sample_width == 1 else b"\x00"  # 8-bit WAV is unsigned
    tmp = path.with_name(path.name + ".part")
    with wave.open(str(tmp), "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(sample_width)
        wav.setframerate(rate)
        wav.writeframes(zero * frames * channels * sample_width)
    tmp.replace(path)
    return path


def _wav_format(path: Path) -> tuple[int, int, int, int] | None:
    """Channels, sample width, rate and frame count of a PCM WAV, or None when unreadable."""
    import wave  # noqa: PLC0415

    try:
        with wave.open(str(path), "rb") as wav:
            return wav.getnchannels(), wav.getsampwidth(), wav.getframerate(), wav.getnframes()
    except (OSError, EOFError, wave.Error):
        return None


def _is_silent_pause(path: Path, fmt: tuple[int, int, int, int]) -> bool:
    import wave  # noqa: PLC0415

    channels, width, rate, frames = fmt
    if rate <= 0 or frames <= 0 or frames / rate > _MAX_SILENT_PAUSE_SECONDS:
        return False
    zero = 0x80 if width == 1 else 0
    try:
        with wave.open(str(path), "rb") as wav:
            data = wav.readframes(frames)
    except (OSError, EOFError, wave.Error):
        return False
    return bool(data) and data.count(zero) == len(data)


def conform_silent_segments(
    segment_wavs: list[Path],
    formats: dict[Path, tuple[int, int, int] | None] | None = None,
) -> tuple[int, int, int] | None:
    """Rewrite silent pauses to the chapter's stitch format; return that format.

    The format (channels, sample width, rate) comes from the spoken segments
    (``_stitch_target``: the most common rate, ties to the higher). A silent
    pause written before any engine output existed (a parallel render, a
    chapter that opens with "…", an engine that is not 24 kHz mono) is
    rewritten to it, keeping its duration, so it never decides the chapter's
    rate or plays at the wrong speed. Spoken segments are never touched here.
    ``formats`` (from ``_segment_format``) is read and updated for each
    rewritten pause. Returns None when no spoken segment's rate is known.
    """
    if formats is None:
        formats = {path: _segment_format(path) for path in segment_wavs}
    headers = [(path, _wav_format(path)) for path in segment_wavs]
    silent = {path for path, fmt in headers if fmt is not None and _is_silent_pause(path, fmt)}
    spoken = [formats[path] for path in segment_wavs if path not in silent and formats[path]]
    target = _stitch_target(spoken)
    if target is None:
        return None
    if silent and target[1] == 0:
        target = (target[0], 2, target[2])  # silence needs a real width
    ref_channels, ref_width, ref_rate = target
    for path, fmt in headers:
        if path not in silent or fmt is None:
            continue
        if fmt[:3] != (ref_channels, ref_width, ref_rate):
            duration_ms = int(round(fmt[3] * 1000 / fmt[2]))
            write_zero_wav(path, channels=ref_channels, sample_width=ref_width, rate=ref_rate, duration_ms=duration_ms)
        formats[path] = target
    return target


def _ffmpeg_concat_entry(path: Path) -> str:
    """Format an absolute path for FFmpeg's concat 'file' protocol."""
    resolved = path.resolve()
    normalized = resolved.as_posix().replace("'", r"'\''")
    return f"file '{normalized}'\n"



# 60 peaks/sec (up from 8) so the tightest tape zoom (3s window, see
# TAPE_ZOOM_PRESETS_SEC in frontend/src/app/layout/waveformTapeZoomPresets.ts)
# yields 180 real peaks across the 180-bar render budget (TAPE_BAR_COUNT) —
# one real sample per bar instead of ~24 samples nearest-neighbor-stretched
# across 180 bars (the "low resolution at full zoom" bug). A 15-min chapter
# sidecar grows from ~8k floats (~43KB JSON) to ~54k floats (~325KB JSON),
# still a single small cached artifact fetched once per chapter open.
PEAKS_PER_SEC = 60
PEAKS_MAX = 200_000
# Bumped 1 -> 2 for the PEAKS_PER_SEC 8->60 density increase above. The
# loader (_load_or_compute_peaks_sidecar in app/api/routers/chapters_assets.py)
# treats any version mismatch against the current SIDECAR_VERSION as stale and
# recomputes, so previously-cached low-density .peaks.json sidecars are
# transparently replaced on next fetch rather than served stale forever.
SIDECAR_VERSION = 2

# DoS guard: the mono-f32le decode below is buffered whole in memory (raw bytes
# plus an array copy) and the peak loop iterates every sample in pure Python —
# both scale with duration * sample_rate with no natural ceiling. Cap the number
# of decoded samples we will materialize; longer inputs are downsampled by
# ffmpeg to stay under it. 20M samples ~= 80 MB raw + 80 MB array, and the
# per-sample Python loop stays bounded regardless of how long the source is.
PEAKS_MAX_DECODE_SAMPLES = 20_000_000


def compute_peaks_sidecar(wav_path: Path) -> dict | None:
    """Computes a downsampled peaks sidecar for wav_path.

    Returns None on any failure (probe failure, ffmpeg failure, empty audio) —
    callers must treat None as "sidecar unavailable," never raise past this
    function.

    Race safety: stats wav_path before AND after the ffmpeg read; if the stat
    changed (a concurrent re-render rewrote the file mid-read), returns None
    rather than risk stamping a torn read as valid data.
    """
    try:
        stat_before = wav_path.stat()
        duration_sec = probe_audio_duration(wav_path)
        sample_rate, channels = probe_audio_stream_info(wav_path)
        if duration_sec <= 0 or sample_rate <= 0:
            return None

        num_peaks = min(math.ceil(duration_sec * PEAKS_PER_SEC), PEAKS_MAX)

        # Bound peak memory/CPU: if the source would decode to more than
        # PEAKS_MAX_DECODE_SAMPLES samples, ask ffmpeg to downsample. Short and
        # typical inputs are unaffected (decode at native rate, byte-identical);
        # long inputs still get a faithful 8-peaks/sec overview at a coarser
        # rate instead of exhausting memory inside the request handler.
        decode_rate = sample_rate
        if duration_sec * sample_rate > PEAKS_MAX_DECODE_SAMPLES:
            decode_rate = max(PEAKS_PER_SEC * 4, int(PEAKS_MAX_DECODE_SAMPLES / duration_sec))

        cmd = ["ffmpeg", "-v", "error", "-i", str(wav_path), "-f", "f32le", "-ac", "1"]
        if decode_rate != sample_rate:
            cmd += ["-ar", str(decode_rate)]
        cmd.append("-")
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=30,
        )
        if proc.returncode != 0:
            return None
        raw = proc.stdout
        samples = array.array("f")
        samples.frombytes(raw[: len(raw) - (len(raw) % 4)])

        bucket_size = max(1, len(samples) // num_peaks)
        peaks = []
        for i in range(0, len(samples), bucket_size):
            chunk = samples[i : i + bucket_size]
            if not chunk:
                continue
            peaks.append(round(min(1.0, max(abs(s) for s in chunk)), 3))
            if len(peaks) >= num_peaks:
                break

        stat_after = wav_path.stat()
        if stat_before.st_size != stat_after.st_size or stat_before.st_mtime_ns != stat_after.st_mtime_ns:
            return None  # torn read — a concurrent re-render happened mid-compute

        return {
            "version": SIDECAR_VERSION,
            "peaks": peaks,
            "duration_sec": duration_sec,
            "sample_rate": sample_rate,
            "channels": channels,
            "peaks_per_sec": PEAKS_PER_SEC,
            "source": {
                "filename": wav_path.name,
                "size_bytes": stat_after.st_size,
                "mtime_ns": stat_after.st_mtime_ns,
            },
        }
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def peaks_sidecar_path(wav_path: Path) -> Path:
    """Return the canonical peaks-sidecar path for ``wav_path`` (sibling ``.peaks.json``)."""
    return wav_path.with_suffix(".peaks.json")


def _read_fresh_sidecar(sidecar_path: Path, stat: os.stat_result, version: int | None = None) -> dict | None:
    """Return the cached sidecar dict iff it exists and is fresh, else None.

    "Fresh" means the cached sidecar's stamped version/size/mtime match
    ``stat`` (the WAV's current stat) — any mismatch (stale re-render or a
    ``SIDECAR_VERSION`` bump) is treated as stale so callers recompute rather
    than serve stale data. Unreadable/corrupt cache files degrade to None.
    """
    if not sidecar_path.exists():
        return None
    try:
        existing = json.loads(sidecar_path.read_text())
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    if not isinstance(existing, dict) or not isinstance(existing.get("source", {}), dict):
        return None
    src = existing.get("source", {})
    if (
        existing.get("version") == (SIDECAR_VERSION if version is None else version)
        and src.get("size_bytes") == stat.st_size
        and src.get("mtime_ns") == stat.st_mtime_ns
    ):
        return existing
    return None


def _atomic_write_sidecar(sidecar_path: Path, sidecar: dict) -> None:
    """Best-effort atomic write of a peaks sidecar (write ``.json.tmp`` → ``os.replace``).

    Caching is best-effort: a failed write (disk full, permission, temp-path
    race) is logged and swallowed so callers still keep the freshly computed
    peaks rather than discarding a valid result or surfacing an error.
    """
    try:
        tmp_path = sidecar_path.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(sidecar))
        os.replace(tmp_path, sidecar_path)
    except OSError:
        logger.warning("Failed to write peaks sidecar at %s", sidecar_path, exc_info=True)


def ensure_peaks_sidecar(wav_path: Path, sidecar_path: Path | None = None) -> dict | None:
    """Return a fresh peaks sidecar for ``wav_path``, computing + caching on miss.

    Single implementation of the sidecar cache format (freshness check +
    atomic write) shared by the lazy GET-route helper
    (``_load_or_compute_peaks_sidecar``) and the render-time finalization hook.

    Returns the sidecar dict (a fresh cached one or a freshly computed one) or
    None when the WAV is unreadable or peaks cannot be computed. Never raises
    past ``compute_peaks_sidecar``'s own None contract.

    Not internally locked: the GET route wraps it in a per-WAV-path lock to
    serialize concurrent requests; the render hook fires once per render so
    needs no lock.
    """
    if sidecar_path is None:
        sidecar_path = peaks_sidecar_path(wav_path)

    # The WAV can be deleted/replaced between a caller's exists() check and
    # this stat by a concurrent re-render; a missing file degrades to None.
    try:
        stat = wav_path.stat()
    except OSError:
        return None

    fresh = _read_fresh_sidecar(sidecar_path, stat)
    if fresh is not None:
        return fresh

    sidecar = compute_peaks_sidecar(wav_path)
    if sidecar is None:
        return None

    _atomic_write_sidecar(sidecar_path, sidecar)
    return sidecar
