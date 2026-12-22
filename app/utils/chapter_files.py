"""Naming for a chapter render's working files (one source for all callers).

Live enqueue, recovered queue rows and recovered fan-out all name the chapter's
text and WAV through these helpers, so a recovered render lands on the same
path a live one would.
"""

from __future__ import annotations

from pathlib import Path


def normalize_split_part(value: object) -> int:
    """Split part as a non-negative int; anything unparseable is part 0."""
    try:
        part = int(value or 0)  # type: ignore[call-overload]
    except (TypeError, ValueError):
        return 0
    return part if part > 0 else 0


def chapter_text_filename(split_part: object = 0) -> str:
    """``chapter.txt`` for the whole chapter, ``chapter_<n>.txt`` for a split part."""
    part = normalize_split_part(split_part)
    return "chapter.txt" if part == 0 else f"chapter_{part}.txt"


def chapter_wav_filename(split_part: object = 0) -> str:
    """The WAV a chapter render writes: the text name's stem plus ``.wav``."""
    return f"{Path(chapter_text_filename(split_part)).stem}.wav"
