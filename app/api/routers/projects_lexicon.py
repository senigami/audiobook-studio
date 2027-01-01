"""Pronunciation lexicon CRUD routes.

Mounted under /api/projects/{project_id}/lexicon by the projects router.

All endpoints validate that the project exists before operating on the
lexicon table, consistent with other project-scoped resources.
"""

from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Form, Request
from fastapi.responses import JSONResponse

from ...core import config
from ...db import get_project, list_lexicon, add_lexicon_entry, update_lexicon_entry, delete_lexicon_entry
from ...db.state_settings import get_settings
from .audition import MAX_AUDITION_CHARS, queue_scratch_renders
from .json_body import read_json_body

logger = logging.getLogger(__name__)

router = APIRouter()


@router.get("/projects/{project_id}/lexicon")
def api_get_lexicon(project_id: str):
    """List every entry that reaches this book: its own, its series' and the global ones."""
    p = get_project(project_id)
    if not p:
        return JSONResponse({"status": "error", "message": "Project not found"}, status_code=404)
    entries = list_lexicon(project_id)
    series = " ".join(str(p.get("series") or "").split()) or None
    return JSONResponse({"status": "ok", "entries": entries, "series": series})


@router.post("/projects/{project_id}/lexicon")
def api_create_lexicon_entry(
    project_id: str,
    word: str = Form(...),
    replacement: str = Form(...),
    scope: str = Form("book"),
):
    """Create a new lexicon entry for a book, its series or every book."""
    p = get_project(project_id)
    if not p:
        return JSONResponse({"status": "error", "message": "Project not found"}, status_code=404)
    try:
        entry_id = add_lexicon_entry(project_id, word, replacement, scope)
    except ValueError as e:
        return JSONResponse({"status": "error", "message": str(e)}, status_code=400)
    return JSONResponse({"status": "ok", "id": entry_id})


@router.put("/projects/{project_id}/lexicon/{entry_id}")
def api_update_lexicon_entry(
    project_id: str,
    entry_id: str,
    word: Optional[str] = Form(None),
    replacement: Optional[str] = Form(None),
):
    """Update an existing lexicon entry."""
    p = get_project(project_id)
    if not p:
        return JSONResponse({"status": "error", "message": "Project not found"}, status_code=404)
    ok = update_lexicon_entry(entry_id, word=word, replacement=replacement)
    if not ok:
        return JSONResponse({"status": "error", "message": "Entry not found"}, status_code=404)
    return JSONResponse({"status": "ok"})


@router.delete("/projects/{project_id}/lexicon/{entry_id}")
def api_delete_lexicon_entry(project_id: str, entry_id: str):
    """Delete a lexicon entry."""
    p = get_project(project_id)
    if not p:
        return JSONResponse({"status": "error", "message": "Project not found"}, status_code=404)
    ok = delete_lexicon_entry(entry_id)
    if not ok:
        return JSONResponse({"status": "error", "message": "Entry not found"}, status_code=404)
    return JSONResponse({"status": "ok"})


@router.post("/projects/{project_id}/lexicon/preview")
async def api_preview_lexicon_entry(project_id: str, request: Request, background_tasks: BackgroundTasks):
    """Render a respelling in the book's voice as a scratch preview."""
    p = get_project(project_id)
    if not p:
        return JSONResponse({"status": "error", "message": "Project not found"}, status_code=404)
    body = await read_json_body(request)
    text = " ".join(str(body.get("text") or "").split())
    if not text:
        return JSONResponse({"status": "error", "message": "Enter a respelling to hear."}, status_code=400)
    if len(text) > MAX_AUDITION_CHARS:
        return JSONResponse({"status": "error", "message": "That is too long to test."}, status_code=400)
    try:
        voice = config.canonical_voice_name(
            p.get("speaker_profile_name") or get_settings().get("default_speaker_profile") or ""
        )
    except ValueError:
        voice = ""
    if not voice:
        return JSONResponse(
            {"status": "error", "message": "Give this book a voice first, so there is one to test with."},
            status_code=400,
        )
    return queue_scratch_renders(
        text, [voice], allow_cloud=body.get("allow_cloud") is True,
        background_tasks=background_tasks, label="Pronunciation test",
    )
