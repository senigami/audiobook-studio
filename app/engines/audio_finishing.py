"""Finishing steps applied to chapter audio on its way into an assembly.

Every step reads a chapter's rendered WAV and writes a new WAV in the
assembly's working folder. The rendered file is never changed, so turning a
step off gives back the untouched audio.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Callable

logger = logging.getLogger(__name__)

SILENCE_TRIM_OFF = "off"
# Longest gap each strength leaves, and how quiet counts as a gap. A longer
# gap is cut down to that length; shorter ones are not touched.
SILENCE_TRIM_STRENGTHS: dict[str, dict[str, float]] = {
    "light": {"max_gap_seconds": 1.2, "threshold_db": -50.0},
    "medium": {"max_gap_seconds": 0.8, "threshold_db": -45.0},
    "strong": {"max_gap_seconds": 0.5, "threshold_db": -40.0},
}
SILENCE_TRIM_CHOICES = (SILENCE_TRIM_OFF, *SILENCE_TRIM_STRENGTHS)


def silence_trim_filter(strength: str) -> str:
    spec = SILENCE_TRIM_STRENGTHS[strength]
    return (
        "silenceremove=stop_periods=-1"
        f":stop_duration={spec['max_gap_seconds']}"
        f":stop_threshold={spec['threshold_db']}dB"
    )


def trim_silence_wav(
    source: Path,
    dest: Path,
    strength: str,
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
) -> int:
    """Write ``dest`` as ``source`` with its long silences shortened."""
    from .proc_utils import run_cmd_stream  # noqa: PLC0415

    cmd = ["ffmpeg", "-y", "-i", str(source), "-vn", "-af", silence_trim_filter(strength), "-f", "wav", str(dest)]
    return run_cmd_stream(cmd, on_output, cancel_check)


def finish_chapters(
    chapters: list[dict[str, str]],
    workdir: Path,
    *,
    silence_trim: str = SILENCE_TRIM_OFF,
    normalize_loudness: bool = False,
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
) -> list[dict[str, str]] | None:
    """Run the requested steps over each chapter; the same list with ``filename`` pointing at the results.

    None when a step fails or the run is cancelled.
    """
    finished: list[dict[str, str]] = []
    for index, chapter in enumerate(chapters, start=1):
        if cancel_check():
            return None
        current = Path(chapter["filename"])
        if not current.exists():
            on_output(f"Missing input audio file: {current.name}\n")
            return None
        if silence_trim != SILENCE_TRIM_OFF:
            trimmed = workdir / f"{index:03d}_trim.wav"
            on_output(f"Trimming silence in chapter {index}...\n")
            rc = trim_silence_wav(current, trimmed, silence_trim, on_output, cancel_check)
            if rc != 0 or not trimmed.exists():
                on_output(f"Failed to trim silence in chapter {index}\n")
                return None
            current = trimmed
        if normalize_loudness:
            from .audio_qa import normalize_chapter_wav  # noqa: PLC0415

            normalized = workdir / f"{index:03d}_norm.wav"
            on_output(f"Normalizing loudness of chapter {index}...\n")
            rc = normalize_chapter_wav(current, normalized, on_output, cancel_check)
            if rc != 0 or not normalized.exists():
                on_output(f"Failed to normalize loudness of chapter {index}\n")
                return None
            current = normalized
        finished.append({**chapter, "filename": str(current)})
    return finished
