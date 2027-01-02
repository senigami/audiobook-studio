"""Loudness measurement, the ACX checks and loudness normalization.

Measurements come from one ffmpeg pass (``astats`` for RMS and noise floor,
``loudnorm`` for integrated loudness and true peak) and are cached beside the
audio as ``<name>.loudness.json``. Normalization writes a new WAV; the source
is only read.
"""

from __future__ import annotations

import json
import logging
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable

logger = logging.getLogger(__name__)

LOUDNESS_SIDECAR_VERSION = 1

# ACX submission limits.
ACX_RMS_MIN_DB = -23.0
ACX_RMS_MAX_DB = -18.0
ACX_PEAK_MAX_DB = -3.0
ACX_NOISE_FLOOR_MAX_DB = -60.0
# Inside a limit but this close to it reads as a warning.
ACX_WARN_MARGIN_DB = 1.0

NORMALIZE_TARGET_LUFS = -20.0
NORMALIZE_TRUE_PEAK_DB = -3.5
NORMALIZE_LRA = 11.0

# Digital silence measures as -inf; it is stored as this floor.
MEASUREMENT_FLOOR_DB = -120.0
MEASURE_TIMEOUT_SECONDS = 300
# EBU R128 leaves out anything quieter, so at or below it there is no loudness to adjust.
UNMEASURABLE_LUFS = -70.0

_ASTATS_LINE = re.compile(r"\]\s*(RMS level dB|Noise floor dB):\s*(\S+)")
_LOUDNORM_JSON = re.compile(r"\{[^{}]*\"input_i\"[^{}]*\}", re.DOTALL)


def _db(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number:  # NaN
        return None
    return max(number, MEASUREMENT_FLOOR_DB) if number != float("inf") else None


def _loudnorm_filter(extra: str = "") -> str:
    return f"loudnorm=I={NORMALIZE_TARGET_LUFS}:TP={NORMALIZE_TRUE_PEAK_DB}:LRA={NORMALIZE_LRA}{extra}"


def _loudnorm_result(stderr: str) -> dict[str, Any] | None:
    match = None
    for match in _LOUDNORM_JSON.finditer(stderr):
        pass
    if match is None:
        return None
    try:
        return json.loads(match.group(0))
    except ValueError:
        return None


def _has_no_loudness(stderr: str) -> bool:
    """True when ffmpeg did measure, and the audio is silent or too short to have a loudness."""
    integrated = _db((_loudnorm_result(stderr) or {}).get("input_i"))
    return integrated is not None and integrated <= UNMEASURABLE_LUFS


def parse_loudness_output(stderr: str) -> dict[str, float] | None:
    """Measurements from the ffmpeg analysis pass's output; None when any is missing."""
    loudnorm = _loudnorm_result(stderr)
    if loudnorm is None:
        return None
    stats: dict[str, float | None] = {}
    # The Overall block comes last, so the last value of each kind wins.
    for label, raw in _ASTATS_LINE.findall(stderr):
        stats[label] = _db(raw)
    measured = {
        "rms_db": stats.get("RMS level dB"),
        "noise_floor_db": stats.get("Noise floor dB"),
        "true_peak_db": _db(loudnorm.get("input_tp")),
        "integrated_lufs": _db(loudnorm.get("input_i")),
        "loudness_range": _db(loudnorm.get("input_lra")),
        "threshold_lufs": _db(loudnorm.get("input_thresh")),
        "target_offset": _db(loudnorm.get("target_offset")),
    }
    if any(value is None for value in measured.values()):
        return None
    return measured  # type: ignore[return-value]


def _run_loudness_analysis(path: Path) -> str | None:
    """What the ffmpeg analysis pass prints; None when ffmpeg is missing, fails or times out."""
    cmd = [
        "ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-vn",
        "-af", "astats=measure_perchannel=none:measure_overall=RMS_level+Noise_floor," + _loudnorm_filter(":print_format=json"),
        "-f", "null", "-",
    ]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=MEASURE_TIMEOUT_SECONDS, check=False)
    except (OSError, subprocess.SubprocessError):
        logger.warning("Loudness measurement could not run for %s", path.name, exc_info=True)
        return None
    if out.returncode != 0:
        return None
    return out.stderr or ""


def measure_loudness(path: Path) -> dict[str, float] | None:
    """Measure one audio file. None when ffmpeg is missing, fails, times out or prints nothing usable."""
    printed = _run_loudness_analysis(path)
    return None if printed is None else parse_loudness_output(printed)


def _range_check(check_id: str, value: float, minimum: float | None, maximum: float | None) -> dict[str, Any]:
    outside = (minimum is not None and value < minimum) or (maximum is not None and value > maximum)
    near = (
        (minimum is not None and value < minimum + ACX_WARN_MARGIN_DB)
        or (maximum is not None and value > maximum - ACX_WARN_MARGIN_DB)
    )
    verdict = "fail" if outside else "warn" if near else "pass"
    return {"id": check_id, "value": round(value, 2), "min": minimum, "max": maximum, "verdict": verdict}


def evaluate_acx(measured: dict[str, float]) -> dict[str, Any]:
    """Each ACX check against its limit, and the worst of them as the overall verdict."""
    checks = [
        _range_check("rms", measured["rms_db"], ACX_RMS_MIN_DB, ACX_RMS_MAX_DB),
        _range_check("peak", measured["true_peak_db"], None, ACX_PEAK_MAX_DB),
        _range_check("noise_floor", measured["noise_floor_db"], None, ACX_NOISE_FLOOR_MAX_DB),
    ]
    verdicts = {c["verdict"] for c in checks}
    overall = "fail" if "fail" in verdicts else "warn" if "warn" in verdicts else "pass"
    return {"verdict": overall, "checks": checks}


def loudness_sidecar_path(audio_path: Path) -> Path:
    return audio_path.with_suffix(".loudness.json")


def read_fresh_loudness_sidecar(audio_path: Path) -> dict | None:
    """The cached measurements when they still describe the file on disk; never measures."""
    from .audio_ops import _read_fresh_sidecar  # noqa: PLC0415

    try:
        stat = audio_path.stat()
    except OSError:
        return None
    return _read_fresh_sidecar(loudness_sidecar_path(audio_path), stat, version=LOUDNESS_SIDECAR_VERSION)


def ensure_loudness_sidecar(audio_path: Path) -> dict | None:
    """Fresh measurements for ``audio_path``, measuring and caching when the cache is missing or stale."""
    from .audio_ops import _atomic_write_sidecar  # noqa: PLC0415

    fresh = read_fresh_loudness_sidecar(audio_path)
    if fresh is not None:
        return fresh
    try:
        stat = audio_path.stat()
    except OSError:
        return None
    measured = measure_loudness(audio_path)
    if measured is None:
        return None
    sidecar = {
        "version": LOUDNESS_SIDECAR_VERSION,
        "source": {"size_bytes": stat.st_size, "mtime_ns": stat.st_mtime_ns},
        "measured": measured,
    }
    _atomic_write_sidecar(loudness_sidecar_path(audio_path), sidecar)
    return sidecar


def acx_status(audio_path: Path) -> str:
    """pass, warn or fail from a fresh cached measurement; unknown when there is none."""
    sidecar = read_fresh_loudness_sidecar(audio_path)
    if not sidecar or not isinstance(sidecar.get("measured"), dict):
        return "unknown"
    try:
        return evaluate_acx(sidecar["measured"])["verdict"]
    except (KeyError, TypeError):
        return "unknown"


def normalize_chapter_wav(
    source: Path,
    dest: Path,
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
) -> int:
    """Write ``dest`` as ``source`` brought to the normalization target (two-pass EBU R128).

    Audio with no loudness to measure (silent, or a fraction of a second) is copied as it is.
    """
    from .audiobook_utils import _probe_sample_rate  # noqa: PLC0415
    from .proc_utils import run_cmd_stream  # noqa: PLC0415

    printed = _run_loudness_analysis(source)
    if printed is not None and _has_no_loudness(printed):
        on_output(f"{source.name} is silent or too short to normalize; left as it is\n")
        shutil.copyfile(source, dest)
        return 0
    measured = None if printed is None else parse_loudness_output(printed)
    if measured is None:
        on_output(f"Could not measure loudness of {source.name}\n")
        return 1
    apply = _loudnorm_filter(
        f":measured_I={measured['integrated_lufs']}:measured_TP={measured['true_peak_db']}"
        f":measured_LRA={measured['loudness_range']}:measured_thresh={measured['threshold_lufs']}"
        f":offset={measured['target_offset']}:linear=true"
    )
    cmd = ["ffmpeg", "-y", "-i", str(source), "-vn", "-af", apply]
    # loudnorm works at 192 kHz; the result goes back to the source rate.
    rate = _probe_sample_rate(source)
    if rate:
        cmd += ["-ar", str(rate)]
    cmd += ["-f", "wav", str(dest)]
    return run_cmd_stream(cmd, on_output, cancel_check)
