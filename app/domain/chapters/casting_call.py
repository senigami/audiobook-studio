"""Casting Call for one chapter: read its suggestions, and apply the accepted ones.

Suggestions are worked out fresh from the chapter each time and stored nowhere.
Accepting goes through ``save_script_assignments``, the path every Cast paint
takes, and only ever touches lines that carry no assignment and that no person
has decided. A suggestion that needs review is accepted only with the speaker
the person chose for it.
"""

from __future__ import annotations

import threading
from typing import Any, Mapping, Sequence

from app.db.characters import create_character, delete_character_if_unused, get_characters
from app.db.core import _db_lock, get_connection
from app.domain.text.casting_call import (
    CASTING_CALL_VERSION,
    CastingLine,
    CastingSuggestion,
    match_character,
    suggest_cast,
)

from . import helpers, speaker_record
from .operations import save_script_assignments

MAX_LIKELY = 3

# One accept at a time: each may create characters, then take them back when its
# save is refused. Always taken before the database lock.
_accept_lock = threading.Lock()


def _read(chapter_id: str) -> dict[str, Any]:
    with _db_lock:
        with get_connection() as conn:
            chapter = helpers._load_chapter_row(conn, chapter_id)
            if chapter is None:
                raise KeyError(f"Chapter not found: {chapter_id}")
            rows = helpers._load_segment_rows(conn, chapter_id)
            revision = helpers._build_base_revision_id(chapter, rows)
    lines = [
        CastingLine(
            id=row["id"],
            text=row.get("text_content") or "",
            # A line a person decided, even as nobody, is not offered again.
            assigned=bool(row.get("character_id") or (row.get("speaker_profile_name") or "").strip())
            or row.get("speaker_basis") == speaker_record.BASIS_YOU,
            spoken=speaker_record.is_spoken(row.get("performance_data")),
            needs_review=speaker_record.needs_review(row),
            basis=speaker_record.stored_basis(row.get("speaker_basis")) or "",
        )
        for row in rows
    ]
    return {
        "project_id": chapter["project_id"],
        "revision": revision,
        "lines": lines,
        "characters": get_characters(chapter["project_id"], chapter_id),
        "cast_lines": {row["id"]: row["character_id"] for row in rows if row.get("character_id")},
        "suggestions": suggest_cast(lines),
    }


def _speakers_by_line(state: dict[str, Any]) -> list[tuple[int, str, str | None]]:
    """(line position, name, character id) for each speaker already known or named."""
    by_id = {character["id"]: character["name"] for character in state["characters"]}
    order = {line.id: index for index, line in enumerate(state["lines"])}
    speakers = [
        (order[line_id], by_id[character_id], character_id)
        for line_id, character_id in state["cast_lines"].items() if character_id in by_id
    ]
    for suggestion in state["suggestions"]:
        if suggestion.name:
            known = match_character(suggestion.name, state["characters"])
            speakers.append((
                order[suggestion.line_id],
                known["name"] if known else suggestion.name,
                known["id"] if known else None,
            ))
    return speakers


def _likely(
    position: int, first: tuple[str, str | None] | None, speakers: list[tuple[int, str, str | None]]
) -> list[dict[str, Any]]:
    """The speakers to offer for a line: its guess, then whoever spoke nearest."""
    likely = {first[0].casefold(): first} if first else {}
    for _, name, character_id in sorted(speakers, key=lambda s: abs(s[0] - position)):
        if len(likely) >= MAX_LIKELY:
            break
        likely.setdefault(name.casefold(), (name, character_id))
    return [{"name": name, "character_id": character_id} for name, character_id in likely.values()]


def get_casting_suggestions(chapter_id: str) -> dict[str, Any]:
    """The chapter's suggested cast. Raises KeyError for an unknown chapter."""
    state = _read(chapter_id)
    order = {line.id: index for index, line in enumerate(state["lines"])}
    speakers = _speakers_by_line(state)
    cast: dict[str, dict[str, Any]] = {}
    lines = []
    for suggestion in state["suggestions"]:
        guess = None
        if suggestion.name:
            key = suggestion.name.casefold()
            if key not in cast:
                known = match_character(suggestion.name, state["characters"])
                cast[key] = {
                    "name": known["name"] if known else suggestion.name,
                    "character_id": known["id"] if known else None,
                    "line_count": 0,
                    "unsure_count": 0,
                }
            cast[key]["line_count"] += 1
            cast[key]["unsure_count"] += 1 if suggestion.needs_review else 0
            guess = (cast[key]["name"], cast[key]["character_id"])
        lines.append({
            "id": suggestion.id,
            "segment_id": suggestion.line_id,
            "start_offset": suggestion.start,
            "end_offset": suggestion.end,
            "quote": suggestion.quote,
            "name": guess[0] if guess else None,
            "basis": suggestion.basis,
            "needs_review": suggestion.needs_review,
            "pronoun": suggestion.pronoun,
            "likely": _likely(order[suggestion.line_id], guess, speakers),
        })
    return {"version": CASTING_CALL_VERSION, "characters": list(cast.values()), "lines": lines}


def accept_casting_suggestions(
    chapter_id: str, suggestion_ids: Sequence[str], choices: Mapping[str, Mapping[str, str]] | None = None
) -> dict[str, Any]:
    """Assign the accepted suggestions, and only those.

    ``choices`` maps a suggestion id to the speaker the person picked for it,
    as ``{"character_id": ...}`` or ``{"name": ...}``. The suggestions are
    worked out again first: an id that is no longer suggested (its line was
    assigned or edited since), one that needs review and has no choice, or a
    choice naming a character that is gone is skipped, never forced. Raises
    KeyError for an unknown chapter and RevisionMismatch when the chapter
    changes between that reading and the save.
    """
    with _accept_lock:
        return _accept(chapter_id, set(suggestion_ids), choices or {})


def _accept(chapter_id: str, wanted: set[str], choices: Mapping[str, Mapping[str, str]]) -> dict[str, Any]:
    state = _read(chapter_id)
    by_id = {character["id"]: character for character in state["characters"]}

    # (suggestion, the character it gets or None for a new one, that character's name)
    chosen: list[tuple[CastingSuggestion, str | None, str]] = []
    for suggestion in state["suggestions"]:
        if suggestion.id not in wanted:
            continue
        choice = choices.get(suggestion.id)
        if choice and choice.get("character_id"):
            known = by_id.get(choice["character_id"])
            if known:
                chosen.append((suggestion, known["id"], known["name"]))
        elif choice:
            known = match_character(choice["name"], state["characters"], partial=False)
            chosen.append((suggestion, known["id"] if known else None, choice["name"]))
        elif suggestion.name and not suggestion.needs_review:
            known = match_character(suggestion.name, state["characters"])
            chosen.append((suggestion, known["id"] if known else None, suggestion.name))
    result = {"applied": len(chosen), "skipped": len(wanted) - len(chosen), "created_characters": []}
    if not chosen:
        return result

    new_ids: dict[str, str] = {}
    created_ids: list[str] = []
    character_ids: dict[str, str] = {}
    for suggestion, known_id, name in chosen:
        key = name.casefold()
        if known_id is None:
            if key not in new_ids:
                new_ids[key] = create_character(state["project_id"], name)
                created_ids.append(new_ids[key])
                result["created_characters"].append(name)
            known_id = new_ids[key]
        character_ids[suggestion.id] = known_id

    order = {line.id: index for index, line in enumerate(state["lines"])}
    texts = {line.id: line.text for line in state["lines"]}
    whole: list[dict[str, Any]] = []
    ranges: list[dict[str, Any]] = []
    # Within a line the later quotation goes first: splitting it off leaves
    # the earlier one's offsets as they were.
    for suggestion in sorted((c[0] for c in chosen), key=lambda s: (order[s.line_id], -s.start)):
        text = texts[suggestion.line_id]
        # Accepted by hand, so the line is the person's from here on.
        speaker = {"character_id": character_ids[suggestion.id], "basis": "you", "needs_review": False}
        if not text[:suggestion.start].strip() and not text[suggestion.end:].strip():
            whole.append({"span_ids": [suggestion.line_id], **speaker})
        else:
            ranges.append({
                "start_span_id": suggestion.line_id,
                "start_offset": suggestion.start,
                "end_span_id": suggestion.line_id,
                "end_offset": suggestion.end,
                **speaker,
            })
    committed: list[bool] = []
    try:
        save_script_assignments(
            chapter_id, assignments=whole, range_assignments=ranges, base_revision_id=state["revision"],
            on_commit=lambda: committed.append(True),
        )
    except Exception:
        # Nothing was assigned here, so the characters made for it go too,
        # unless another save has given one a line since.
        if not committed:
            for character_id in created_ids:
                delete_character_if_unused(character_id)
        raise
    return result
