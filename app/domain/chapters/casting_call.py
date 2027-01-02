"""Casting Call for one chapter: read its suggestions, and apply the accepted ones.

Suggestions are worked out fresh from the chapter each time and stored nowhere.
Accepting goes through ``save_script_assignments``, the path every Cast paint
takes, and only ever touches lines that carry no assignment.
"""

from __future__ import annotations

import json
from typing import Any, Sequence

from app.db.characters import create_character, delete_character, get_characters
from app.db.core import _db_lock, get_connection
from app.domain.text.casting_call import (
    CASTING_CALL_VERSION,
    CastingLine,
    CastingSuggestion,
    match_character,
    suggest_cast,
)

from . import helpers
from .operations import save_script_assignments

# Mirrors the kinds the audiobook reads by default (rendering.py).
_SPOKEN_KINDS = frozenset({"narration", "dialogue", "attribution", "action_context"})


def _is_spoken(row: dict[str, Any]) -> bool:
    raw = row.get("performance_data")
    if not raw:
        return True
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return True
    return not isinstance(data, dict) or data.get("kind") in _SPOKEN_KINDS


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
            assigned=bool(row.get("character_id") or (row.get("speaker_profile_name") or "").strip()),
            spoken=_is_spoken(row),
        )
        for row in rows
    ]
    return {
        "project_id": chapter["project_id"],
        "revision": revision,
        "lines": lines,
        "characters": get_characters(chapter["project_id"], chapter_id),
        "suggestions": suggest_cast(lines),
    }


def get_casting_suggestions(chapter_id: str) -> dict[str, Any]:
    """The chapter's suggested cast. Raises KeyError for an unknown chapter."""
    state = _read(chapter_id)
    cast: dict[str, dict[str, Any]] = {}
    lines = []
    for suggestion in state["suggestions"]:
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
        cast[key]["unsure_count"] += 1 if suggestion.unsure else 0
        lines.append({
            "id": suggestion.id,
            "segment_id": suggestion.line_id,
            "start_offset": suggestion.start,
            "end_offset": suggestion.end,
            "quote": suggestion.quote,
            "name": cast[key]["name"],
            "basis": suggestion.basis,
            "unsure": suggestion.unsure,
        })
    return {"version": CASTING_CALL_VERSION, "characters": list(cast.values()), "lines": lines}


def accept_casting_suggestions(chapter_id: str, suggestion_ids: Sequence[str]) -> dict[str, Any]:
    """Assign the accepted suggestions, and only those.

    The suggestions are worked out again first: an id that is no longer
    suggested (its line was assigned or edited since) is skipped, never forced.
    Raises KeyError for an unknown chapter and RevisionMismatch when the
    chapter changes between that reading and the save.
    """
    wanted = set(suggestion_ids)
    state = _read(chapter_id)
    chosen: list[CastingSuggestion] = [s for s in state["suggestions"] if s.id in wanted]
    result = {"applied": len(chosen), "skipped": len(wanted) - len(chosen), "created_characters": []}
    if not chosen:
        return result

    character_ids: dict[str, str] = {}
    created_ids: list[str] = []
    for suggestion in chosen:
        key = suggestion.name.casefold()
        if key in character_ids:
            continue
        known = match_character(suggestion.name, state["characters"])
        if known:
            character_ids[key] = known["id"]
        else:
            character_ids[key] = create_character(state["project_id"], suggestion.name)
            created_ids.append(character_ids[key])
            result["created_characters"].append(suggestion.name)

    order = {line.id: index for index, line in enumerate(state["lines"])}
    texts = {line.id: line.text for line in state["lines"]}
    whole: list[dict[str, Any]] = []
    ranges: list[dict[str, Any]] = []
    # Within a line the later quotation goes first: splitting it off leaves
    # the earlier one's offsets as they were.
    for suggestion in sorted(chosen, key=lambda s: (order[s.line_id], -s.start)):
        text = texts[suggestion.line_id]
        character_id = character_ids[suggestion.name.casefold()]
        if not text[:suggestion.start].strip() and not text[suggestion.end:].strip():
            whole.append({"span_ids": [suggestion.line_id], "character_id": character_id})
        else:
            ranges.append({
                "start_span_id": suggestion.line_id,
                "start_offset": suggestion.start,
                "end_span_id": suggestion.line_id,
                "end_offset": suggestion.end,
                "character_id": character_id,
            })
    try:
        save_script_assignments(
            chapter_id, assignments=whole, range_assignments=ranges, base_revision_id=state["revision"],
        )
    except Exception:
        # Nothing was assigned, so the characters made for it go too.
        for character_id in created_ids:
            delete_character(character_id)
        raise
    return result
