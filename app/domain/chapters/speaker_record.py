"""Who says each line, and how that was decided (#810).

Two columns on ``chapter_segments`` hold the record Studio shares with
Storyteller Stage: ``speaker_basis`` (the API's ``basis``) and ``needs_review``.
A line is unsettled only when it is spoken, has no speaker, and was sent or
found as unresolved. A line whose basis is ``you`` is never replaced by
anything automatic.
"""

from __future__ import annotations

import json
from typing import Any, Mapping

BASIS_YOU = "you"
BASIS_TEXT = "text"
BASIS_AI = "ai"
BASIS_PRONOUN = "pronoun"
# The API also takes "empty", "" and null for "nobody knows"; all store NULL.
BASES = frozenset({BASIS_YOU, BASIS_TEXT, BASIS_AI, BASIS_PRONOUN})
EMPTY_BASES = frozenset({"", "empty"})

# Mirrors the kinds the audiobook reads by default (rendering.py).
SPOKEN_KINDS = frozenset({"narration", "dialogue", "attribution", "action_context"})


def is_spoken(performance_data: Any) -> bool:
    if not performance_data:
        return True
    try:
        data = json.loads(performance_data) if isinstance(performance_data, str) else performance_data
    except ValueError:
        return True
    return not isinstance(data, dict) or data.get("kind") in SPOKEN_KINDS


def stored_basis(value: Any) -> str | None:
    return value if value in BASES else None


def _clean(value: Any) -> str | None:
    text = str(value).strip() if value is not None else ""
    return text or None


def speaker_of(row: Mapping[str, Any]) -> tuple[str | None, str | None]:
    """The line's own speaker: its character and its voice override."""
    return _clean(row.get("character_id")), _clean(row.get("speaker_profile_name"))


def needs_review(row: Mapping[str, Any]) -> bool:
    return bool(row.get("needs_review")) and not any(speaker_of(row)) and is_spoken(row.get("performance_data"))


def sends_record(entry: Mapping[str, Any]) -> bool:
    return "basis" in entry or "needs_review" in entry


def is_automatic(entry: Mapping[str, Any]) -> bool:
    """Whether a write says something other than a person made it."""
    if "basis" in entry and stored_basis(entry["basis"]) != BASIS_YOU:
        return True
    return bool(entry.get("needs_review"))


def is_protected(entry: Mapping[str, Any], row: Mapping[str, Any]) -> bool:
    return row.get("speaker_basis") == BASIS_YOU and is_automatic(entry)


def record_for(
    entry: Mapping[str, Any], row: Mapping[str, Any], speaker: tuple[str | None, str | None], *, spoken: bool
) -> tuple[str | None, int]:
    """(basis, needs_review) a line holds after ``entry`` gives it ``speaker``.

    An entry that sends neither field is a person's choice when it names a
    speaker or changes one; a cue edit that repeats the line's speaker is not.
    """
    has_speaker = any(speaker)
    changed = speaker != speaker_of(row)
    chose_speaker = changed or "performance_data" not in entry
    current_basis = stored_basis(row.get("speaker_basis"))
    current_review = bool(row.get("needs_review"))

    if "basis" in entry:
        basis = stored_basis(entry["basis"])
    elif "needs_review" in entry:
        basis = None if changed else current_basis
    elif has_speaker and chose_speaker:
        basis = BASIS_YOU
    elif changed:
        basis = None
    elif current_review and chose_speaker:
        basis = BASIS_YOU  # the person settled an unsure line on the default voice
    else:
        basis = current_basis

    if has_speaker or not spoken:
        review = False
    elif "needs_review" in entry:
        review = bool(entry["needs_review"])
    elif "basis" in entry:
        review = basis != BASIS_YOU and basis != BASIS_TEXT
    else:
        review = False if chose_speaker else current_review
    return basis, int(review)


def has_columns(conn) -> bool:
    """False only on a bare schema that predates the columns."""
    columns = {row[1] for row in conn.execute("PRAGMA table_info(chapter_segments)")}
    return {"speaker_basis", "needs_review"} <= columns
