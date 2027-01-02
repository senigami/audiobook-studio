"""Listening notes for a chapter, and turning one into a render of its line.

A note's render goes through the line render route that Revise uses; this
module queues nothing itself.
"""

from __future__ import annotations

import json
import math

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import JSONResponse

from ...db import chapter_notes
from .generation_segments import api_generate_segments
from .json_body import read_json_body

router = APIRouter(prefix="/api", tags=["chapter-notes"])


def _require_chapter(chapter_id: str) -> None:
    if not chapter_notes.chapter_exists(chapter_id):
        raise HTTPException(status_code=404, detail="Chapter not found.")


def _position(raw) -> float | None:
    if raw is None:
        return None
    # bool is an int subclass; a JSON true must not read as one second.
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or raw < 0:
        raise HTTPException(status_code=400, detail="The note's time must be zero or more seconds.")
    return float(raw)


@router.get("/chapters/{chapter_id}/notes")
def api_list_chapter_notes(chapter_id: str):
    _require_chapter(chapter_id)
    return JSONResponse({
        "version": chapter_notes.NOTES_VERSION,
        "notes": chapter_notes.list_chapter_notes(chapter_id),
    })


@router.post("/chapters/{chapter_id}/notes")
async def api_add_chapter_note(chapter_id: str, request: Request):
    body = await read_json_body(request)
    _require_chapter(chapter_id)
    text = body.get("text")
    text = text.strip() if isinstance(text, str) else ""
    if not text:
        raise HTTPException(status_code=400, detail="Write something in the note first.")
    if len(text) > chapter_notes.MAX_NOTE_CHARS:
        raise HTTPException(
            status_code=400,
            detail=f"A note can be at most {chapter_notes.MAX_NOTE_CHARS} characters.",
        )
    position = _position(body.get("position_seconds"))
    segment_id = body.get("segment_id")
    note = chapter_notes.add_chapter_note(chapter_id, segment_id, text, position) if isinstance(segment_id, str) else None
    if note is None:
        raise HTTPException(status_code=400, detail="Choose a line of this chapter for the note.")
    return JSONResponse({"status": "success", "note": note})


@router.delete("/chapters/{chapter_id}/notes/{note_id}")
def api_delete_chapter_note(chapter_id: str, note_id: str):
    if not chapter_notes.delete_chapter_note(chapter_id, note_id):
        raise HTTPException(status_code=404, detail="Note not found.")
    return JSONResponse({"status": "success"})


@router.post("/chapters/{chapter_id}/notes/{note_id}/rerender")
def api_rerender_note_line(chapter_id: str, note_id: str, background_tasks: BackgroundTasks):
    note = chapter_notes.get_chapter_note(chapter_id, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found.")
    if not chapter_notes.note_line_still_in_chapter(chapter_id, note):
        raise HTTPException(status_code=409, detail="That line is no longer in the chapter.")
    queued = api_generate_segments(background_tasks, segment_ids=note["segment_id"], speaker_profile=None)
    if queued.status_code != 200:
        return queued
    job_id = json.loads(queued.body)["job_id"]
    return JSONResponse({
        "status": "success",
        "job_id": job_id,
        "note": chapter_notes.mark_note_rerender(chapter_id, note_id, job_id),
    })
