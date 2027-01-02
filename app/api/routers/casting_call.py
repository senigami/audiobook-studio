"""Casting Call: a chapter's suggested cast, and accepting part of it."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from ...db.chapter_locks import CHAPTER_BUSY_MESSAGE, ChapterLockHeldError
from ...db.segment_contiguity import ContiguityViolation
from ...domain.chapters import casting_call
from ...domain.chapters.helpers import RevisionMismatch
from .json_body import read_json_body

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["casting-call"])

# Far above any real chapter: one Accept covers the whole of it.
MAX_ACCEPTED = 50_000
MAX_NAME_CHARS = 80
CHANGED_MESSAGE = "The chapter changed while you were choosing. Look at the suggestions again."


def _read_choices(value) -> dict[str, dict[str, str]]:
    """``{suggestion id: {"character_id": ...} or {"name": ...}}``, or a 400."""
    bad = HTTPException(status_code=400, detail="A chosen speaker needs a cast member or a name of 80 characters or less.")
    if value is None:
        return {}
    if not isinstance(value, dict) or len(value) > MAX_ACCEPTED:
        raise bad
    choices = {}
    for suggestion_id, choice in value.items():
        if not isinstance(choice, dict) or len(choice) != 1:
            raise bad
        key, chosen = next(iter(choice.items()))
        chosen = chosen.strip() if isinstance(chosen, str) else ""
        if key not in ("character_id", "name") or not chosen or len(chosen) > MAX_NAME_CHARS:
            raise bad
        choices[suggestion_id] = {key: chosen}
    return choices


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
    choices = _read_choices(body.get("choices"))
    try:
        result = await run_in_threadpool(casting_call.accept_casting_suggestions, chapter_id, ids, choices)
    except KeyError:
        raise HTTPException(status_code=404, detail="Chapter not found.") from None
    except (RevisionMismatch, ContiguityViolation):
        raise HTTPException(status_code=409, detail=CHANGED_MESSAGE) from None
    except ChapterLockHeldError:
        raise HTTPException(status_code=409, detail=CHAPTER_BUSY_MESSAGE) from None
    return JSONResponse({"status": "success", **result})
