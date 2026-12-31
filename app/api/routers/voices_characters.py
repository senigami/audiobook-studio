import logging
from typing import Optional
from fastapi import APIRouter, Form, Query, Request
from fastapi.responses import JSONResponse
from ... import db

logger = logging.getLogger(__name__)

router = APIRouter()

@router.get("/projects/{project_id}/characters")
def api_list_characters(project_id: str, chapter_id: Optional[str] = Query(None)):
    return JSONResponse({"status": "ok", "characters": db.get_characters(project_id, chapter_id=chapter_id)})

@router.get("/projects/{project_id}/characters/rollup")
def api_character_rollup(project_id: str):
    """Per-book line and word counts and voice source for every character."""
    return JSONResponse({"status": "ok", **db.get_character_rollup(project_id)})

@router.post("/projects/{project_id}/characters")
def api_create_character_route(
    project_id: str,
    name: str = Form(...),
    speaker_profile_name: Optional[str] = Form(None),
    color: Optional[str] = Form(None),
    chapter_id: Optional[str] = Form(None),
):
    normalized_profile_name = (speaker_profile_name or "").strip() or None
    normalized_chapter_id = (chapter_id or "").strip() or None
    cid = db.create_character(project_id, name, normalized_profile_name, color=color, chapter_id=normalized_chapter_id)
    return JSONResponse({"status": "ok", "id": cid, "character_id": cid})

@router.put("/characters/{character_id}")
async def api_update_character_route(
    character_id: str,
    request: Request,
    name: Optional[str] = Form(None),
    speaker_profile_name: Optional[str] = Form(None),
    color: Optional[str] = Form(None),
):
    updates = {}
    if name is not None: updates["name"] = name
    form = await request.form()
    if "speaker_profile_name" in form:
        updates["speaker_profile_name"] = (str(form.get("speaker_profile_name") or "").strip() or None)
    if color is not None: updates["color"] = color
    db.update_character(character_id, **updates)
    return JSONResponse({"status": "ok"})

@router.delete("/characters/{character_id}")
def api_delete_character_route(character_id: str):
    db.delete_character(character_id)
    return JSONResponse({"status": "ok"})

@router.post("/characters/{character_id}/promote")
def api_promote_character_route(character_id: str):
    """Promote a chapter-scoped temp character to book scope (sets chapter_id = NULL)."""
    success = db.promote_character(character_id)
    if not success:
        return JSONResponse({"status": "error", "message": "Character not found"}, status_code=404)
    return JSONResponse({"status": "ok", "character_id": character_id})
