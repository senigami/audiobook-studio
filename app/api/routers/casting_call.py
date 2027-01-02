"""Casting Call: a chapter's suggested cast, and accepting part of it."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from ...db.segment_contiguity import ContiguityViolation
from ...domain.chapters import casting_call
from ...domain.chapters.helpers import RevisionMismatch
from .json_body import read_json_body

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["casting-call"])

MAX_ACCEPTED = 2000
CHANGED_MESSAGE = "The chapter changed while you were choosing. Look at the suggestions again."


@router.get("/chapters/{chapter_id}/casting-suggestions")
def api_get_casting_suggestions(chapter_id: str):
    try:
        return JSONResponse(casting_call.get_casting_suggestions(chapter_id))
    except KeyError:
        raise HTTPException(status_code=404, detail="Chapter not found.") from None


@router.post("/chapters/{chapter_id}/casting-suggestions/accept")
async def api_accept_casting_suggestions(chapter_id: str, request: Request):
    body = await read_json_body(request)
    ids = body.get("suggestion_ids")
    if not isinstance(ids, list) or not ids or not all(isinstance(item, str) for item in ids):
        raise HTTPException(status_code=400, detail="Choose at least one suggestion to accept.")
    if len(ids) > MAX_ACCEPTED:
        raise HTTPException(status_code=400, detail=f"At most {MAX_ACCEPTED} suggestions can be accepted at once.")
    try:
        result = casting_call.accept_casting_suggestions(chapter_id, ids)
    except KeyError:
        raise HTTPException(status_code=404, detail="Chapter not found.") from None
    except (RevisionMismatch, ContiguityViolation):
        raise HTTPException(status_code=409, detail=CHANGED_MESSAGE) from None
    return JSONResponse({"status": "success", **result})
