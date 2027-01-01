import anyio
import logging
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Form, File, UploadFile, Request, HTTPException
from fastapi.responses import JSONResponse

from ...db import (
    list_chapters, reconcile_project_audio, create_chapter, update_chapter,
    get_chapter, delete_chapter, reset_chapter_audio, get_connection,
    get_chapter_segments, update_segment, update_segments_status_bulk, update_segments_bulk,
)
from ...core import config
from .json_body import read_json_body
from ...utils.text.textops import compute_chapter_metrics, get_text_stats
from ...utils.text.manuscript_import import (
    UnreadableManuscriptError, UnsupportedManuscriptError, manuscript_text_from_upload,
)
from ...db.projects import get_project
from ...db.state import get_jobs, get_settings
from ...db.state import update_job
from ...core.constants import DEFAULT_VOICE_SENTINEL
from ..ws import broadcast_chapter_updated, broadcast_queue_update
from ...domain.chunk_groups import default_voice_profile, load_chunk_segments, rows_as_groups
from ...db.chapter_locks import ChapterLockHeldError
from ...db.chapters import ChapterTextConflict
from ...db.segment_contiguity import OUT_OF_STEP_MESSAGE, ContiguityViolation
from ...domain.chapters.operations import split_segment, SegmentSplitOffsetError
from ...domain.chapters.performance_schema import PerformanceDataValidationError, encode_performance_data

# Sub-modules
from .job_control import cancel_jobs_for_chapters
from .chapters_models import BulkStatusUpdate, BulkSegmentsUpdate, SEGMENT_AUDIO_STATUSES
from .chapters_production import router as production_router
from .chapters_assets import (
    router as assets_router,
)



logger = logging.getLogger(__name__)


router = APIRouter(prefix="/api", tags=["chapters"])

# Include sub-routers
router.include_router(production_router)
router.include_router(assets_router)


@router.get("/projects/{project_id}/chapters")
def api_list_project_chapters(project_id: str):
    reconcile_project_audio(project_id)
    from ...domain.chapters.loudness import add_acx_status
    return JSONResponse(add_acx_status(project_id, list_chapters(project_id)))


@router.post("/projects/{project_id}/chapters")
async def api_create_chapter(
    project_id: str,
    title: str = Form(...),
    text_content: Optional[str] = Form(""),
    sort_order: int = Form(0),
    file: Optional[UploadFile] = File(None)
):
    text = text_content
    if file:
        content = await file.read()
        try:
            text = await anyio.to_thread.run_sync(manuscript_text_from_upload, file.filename, content)
        except (UnsupportedManuscriptError, UnreadableManuscriptError) as exc:
            return JSONResponse({"status": "error", "message": str(exc)}, status_code=400)

    def process():
        metrics = compute_chapter_metrics(text)
        cid = create_chapter(project_id, title, text, sort_order, **metrics)
        return get_chapter(cid)

    chapter_data = await anyio.to_thread.run_sync(process)
    return JSONResponse({"status": "ok", "chapter": chapter_data})


@router.post("/chapters/import-preview")
async def api_preview_manuscript_import(file: UploadFile = File(...)):
    """Read a manuscript file the way chapter import would and report its word count.

    Nothing is stored. The Add Chapter sheet uses it for .docx and .md rows, whose
    text the browser cannot count on its own.
    """
    content = await file.read()
    try:
        text = await anyio.to_thread.run_sync(manuscript_text_from_upload, file.filename, content)
    except (UnsupportedManuscriptError, UnreadableManuscriptError) as exc:
        return JSONResponse({"status": "error", "message": str(exc)}, status_code=400)
    return JSONResponse({"status": "ok", "word_count": get_text_stats(text)["word_count"]})


async def _read_body_up_to(request: Request, limit: int) -> Optional[bytes]:
    """The request body, or None once it passes ``limit``; the rest is never read."""
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/chapters/epub-preview")
async def api_preview_epub_import(request: Request):
    """Read an EPUB's own chapter list and return the text under each entry.

    The file is the request body itself, not a form field: a form is parsed
    (and spooled to disk) before a handler can count it, and a chunked upload
    declares no length to refuse up front. Nothing is stored. The Add Chapter
    sheet lists the chapters for review and sends the ones kept through the
    ordinary chapter import.
    """
    from ...utils.text import epub_import

    too_large = JSONResponse({"status": "error", "message": "This EPUB file is too large to import."}, status_code=413)
    limit = epub_import.MAX_EPUB_UPLOAD_BYTES
    try:
        if int(request.headers.get("content-length") or 0) > limit:
            return too_large
    except ValueError:
        pass
    content = await _read_body_up_to(request, limit)
    if content is None:
        return too_large
    try:
        book = await anyio.to_thread.run_sync(epub_import.epub_to_chapters, content)
    except UnreadableManuscriptError as exc:
        return JSONResponse({"status": "error", "message": str(exc)}, status_code=400)
    return JSONResponse({
        "status": "ok",
        "title": book.title,
        "chapters": [
            {"title": chapter.title, "text": chapter.text, "word_count": get_text_stats(chapter.text)["word_count"]}
            for chapter in book.chapters
        ],
    })


@router.get("/chapters/{chapter_id}")
def api_get_chapter_details(chapter_id: str, project_id: Optional[str] = None):
    c = get_chapter(chapter_id, project_id=project_id)
    if not c:
        return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
    return JSONResponse(c)


@router.put("/chapters/{chapter_id}")
async def api_update_chapter_details(
    chapter_id: str,
    request: Request,
    title: Optional[str] = Form(None),
    text_content: Optional[str] = Form(None),
    speaker_profile_name: Optional[str] = Form(None),
    base_revision: Optional[str] = Form(None),
):
    # The form is read here, so a field sent empty is told apart from one not
    # sent. The save, its metrics and the read-back are synchronous work and
    # run on a worker thread: a long chapter must not block the event loop
    # and every other request with it (#530).
    form_data = await request.form()
    present = {name for name in ("title", "text_content", "speaker_profile_name") if name in form_data}
    return await anyio.to_thread.run_sync(
        _save_chapter_details,
        chapter_id, present, title, text_content, speaker_profile_name, base_revision,
    )


def _save_chapter_details(
    chapter_id: str,
    present: set,
    title: Optional[str],
    text_content: Optional[str],
    speaker_profile_name: Optional[str],
    base_revision: Optional[str],
) -> JSONResponse:
    updates = {}
    if "title" in present:
        updates["title"] = title or ""
    if "text_content" in present:
        # A text save must name the revision it was edited from; with none there
        # is nothing to check, and the write could overwrite newer text (#360).
        if not base_revision:
            return JSONResponse({
                "status": "error",
                "message": "A chapter text save must include the revision it was edited from.",
            }, status_code=428)
        updates["text_content"] = text_content or ""
        metrics = compute_chapter_metrics(updates["text_content"])
        updates.update(metrics)
    if "speaker_profile_name" in present:
        normalized_profile_name = (speaker_profile_name.strip() or None) if speaker_profile_name else None
        if normalized_profile_name == DEFAULT_VOICE_SENTINEL:
            normalized_profile_name = None
        updates["speaker_profile_name"] = normalized_profile_name

    lost_assignments_count = 0
    result = None
    if updates:
        try:
            result = update_chapter(chapter_id, base_revision=base_revision, **updates)
        except ChapterTextConflict as conflict:
            return JSONResponse({
                "status": "conflict",
                "message": "This chapter's text changed since you started editing.",
                "current_revision": conflict.current_revision,
            }, status_code=409)
        if isinstance(result, dict):
            lost_assignments_count = result.get("lost_assignments_count", 0)
        broadcast_chapter_updated(chapter_id)

    # Task 6 (RC-1 fix): surface how many manual assignments an ordinary text save
    # actually lost, so the UI can warn -- previously only the explicit resync route's
    # preview showed this.
    chapter = get_chapter(chapter_id)
    if chapter is not None and isinstance(result, dict) and result.get("text_revision"):
        # Report the revision of the text this save wrote, not of whatever the
        # read above found: if another writer landed in between, the editor's
        # next save must be refused, not based on text it never saw.
        chapter["text_revision"] = result["text_revision"]
    return JSONResponse({
        "status": "ok",
        "chapter": chapter,
        "lost_assignments_count": lost_assignments_count,
    })


@router.delete("/chapters/{chapter_id}")
def api_delete_chapter_route(chapter_id: str):
    cancel_jobs_for_chapters([chapter_id])
    success = delete_chapter(chapter_id)
    if success:
        return JSONResponse({"status": "ok"})
    return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)


@router.delete("/chapters/{chapter_id}/record")
def api_delete_chapter_record(chapter_id: str):
    reset_chapter_audio(chapter_id)
    return JSONResponse({"status": "ok"})


@router.post("/chapters/{chapter_id}/reset")
def api_reset_chapter_audio_route(chapter_id: str):
    # 1. Cancel any active jobs for this chapter
    existing = get_jobs()
    from ...orchestration.scheduler.orchestrator import create_orchestrator
    orchestrator = create_orchestrator()
    for jid, j in existing.items():
        if getattr(j, 'chapter_id', None) == chapter_id or j.chapter_file == chapter_id:
            if not orchestrator.cancel(jid):
                update_job(jid, status="cancelled", log="Cancelled by chapter reset.")

    # 2. Reset in DB (and delete queue item)
    reset_chapter_audio(chapter_id)

    # 3. Notify UI
    broadcast_queue_update()

    return JSONResponse({"status": "ok"})


@router.post("/chapters/{chapter_id}/cancel")
def cancel_chapter_generation_route(chapter_id: str):
    """Cancels all active jobs (granular or full chapter) associated with this chapter id."""
    existing = get_jobs()
    cancelled_count = 0
    from ...orchestration.scheduler.orchestrator import create_orchestrator
    orchestrator = create_orchestrator()
    for jid, j in existing.items():
        if getattr(j, 'chapter_id', None) == chapter_id or j.chapter_file == chapter_id:
            if not orchestrator.cancel(jid):
                update_job(jid, status="cancelled", log="Cancelled by user via chapter editor.")
            cancelled_count += 1

    try:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("UPDATE processing_queue SET status = 'cancelled' WHERE chapter_id = ? AND status IN ('queued', 'waiting_for_resources', 'preparing', 'running', 'finalizing')", (chapter_id,))
            cursor.execute("UPDATE chapters SET audio_status = 'unprocessed' WHERE id = ? AND audio_status = 'processing'", (chapter_id,))
            cursor.execute("UPDATE chapter_segments SET audio_status = 'unprocessed' WHERE chapter_id = ? AND audio_status = 'processing'", (chapter_id,))
            conn.commit()
    except Exception as e:
        logger.error(f"Error cancelling chapter {chapter_id} in DB: {e}")

    return JSONResponse({"status": "ok", "cancelled_count": cancelled_count})


@router.get("/projects/{project_id}/chapters/{chapter_id}/render_groups")
def api_get_chapter_render_groups(project_id: str, chapter_id: str):
    chapter = get_chapter(chapter_id)
    if not chapter or chapter.get("project_id") != project_id:
        return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)

    default_profile = default_voice_profile(None, chapter, get_project(project_id) or {}, get_settings())

    segments = load_chunk_segments(chapter_id)
    groups = rows_as_groups(segments, default_profile)

    result = []
    for idx, group in enumerate(groups):
        result.append({
            "index": idx,
            "segment_ids": [seg["id"] for seg in group["segments"]],
            "engine": group["engine"],
            "char_count": group["text_length"],
        })

    return JSONResponse({"count": len(result), "groups": result})


@router.get("/chapters/{chapter_id}/segments")
def api_get_segments(chapter_id: str):
    # #232 Task 009: segment_order is a derived-on-write convenience column
    # (ordering authority is start_offset); it has zero frontend readers, so stop serving it over the
    # API here even though the DB column itself is untouched (internal
    # callers of get_chapter_segments() still receive it -- e.g.
    # tests/db/test_sync_chapter_segments_offsets.py sorts by it directly).
    segments = [
        {k: v for k, v in seg.items() if k != "segment_order"}
        for seg in get_chapter_segments(chapter_id)
    ]
    return JSONResponse({"segments": segments})


# Untrusted request bodies for PUT /segments/{id} are forwarded into
# `update_segment(segment_id, **updates)`, which builds `UPDATE chapter_segments
# SET {col} = ? ...` using request-supplied dict KEYS directly as column names
# (values are parameterized/safe, but column names are not). This is the complete
# set of fields real callers send today (mirrors `updateSegment`'s payload type in
# frontend/src/api/index.ts) — reject anything outside it rather than silently
# passing an arbitrary key through as a column name.
SEGMENT_UPDATE_ALLOWED_FIELDS = {"character_id", "speaker_profile_name", "audio_status", "text_content", "performance_data"}
# Bulk writes skip the text splice that keeps line positions in step, so text
# edits go through PUT /segments/{id} only.
BULK_SEGMENT_UPDATE_ALLOWED_FIELDS = SEGMENT_UPDATE_ALLOWED_FIELDS - {"text_content"}


def _validated_audio_status(updates: dict) -> None:
    """Reject an audio_status a segment row cannot hold with 400 (#531)."""
    if "audio_status" in updates and updates["audio_status"] not in SEGMENT_AUDIO_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"audio_status must be one of: {', '.join(sorted(SEGMENT_AUDIO_STATUSES))}.",
        )


def _validated_performance_updates(updates: dict) -> dict:
    """Reject a malformed performance_data with 400 before any row is written.

    The DB layer validates again on write; checking here turns a bad payload
    into a client error instead of a 500.
    """
    if "performance_data" in updates:
        try:
            encode_performance_data(updates["performance_data"])
        except PerformanceDataValidationError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid performance_data: {exc}") from None
    return updates


@router.put("/segments/{segment_id}")
async def api_update_segment_route(segment_id: str, request: Request):
    updates = await read_json_body(request)

    unknown_fields = set(updates) - SEGMENT_UPDATE_ALLOWED_FIELDS
    if unknown_fields:
        raise HTTPException(status_code=400, detail=f"Unsupported field(s): {', '.join(sorted(unknown_fields))}")

    # Normalize: empty strings for IDs/Profiles should be None
    for k in ["speaker_profile_name", "character_id"]:
        if k in updates and updates[k] == "":
            updates[k] = None
    _validated_audio_status(updates)
    _validated_performance_updates(updates)
    # An empty line would share its start offset with the next line.
    if "text_content" in updates and not (updates["text_content"] or ""):
        raise HTTPException(status_code=400, detail="A line can't be empty.")

    try:
        success = await anyio.to_thread.run_sync(
            lambda: update_segment(segment_id, **updates)
        )
    except ChapterLockHeldError:
        raise HTTPException(
            status_code=409,
            detail="This chapter is busy with another change. Try again in a moment.",
        ) from None
    except ContiguityViolation:
        raise HTTPException(status_code=409, detail=OUT_OF_STEP_MESSAGE) from None
    return JSONResponse({"status": "ok" if success else "error"})


@router.post("/segments/{segment_id}/split")
async def api_split_segment(segment_id: str, request: Request):
    body = await read_json_body(request)
    offset = body.get("offset")
    # bool is an int subclass; a JSON true must not read as offset 1.
    if not isinstance(offset, int) or isinstance(offset, bool):
        raise HTTPException(status_code=400, detail="offset must be an integer.")
    try:
        data = await anyio.to_thread.run_sync(lambda: split_segment(segment_id, offset))
    except SegmentSplitOffsetError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    except ChapterLockHeldError:
        raise HTTPException(
            status_code=409,
            detail="This chapter is busy with another change. Try again in a moment.",
        ) from None
    except ContiguityViolation:
        raise HTTPException(status_code=409, detail=OUT_OF_STEP_MESSAGE) from None
    if data is None:
        raise HTTPException(status_code=404, detail="Segment not found.")
    # Same row shape as GET /chapters/{id}/segments, which omits segment_order.
    return JSONResponse({
        "segments": [{k: v for k, v in seg.items() if k != "segment_order"} for seg in data["segments"]],
    })


@router.post("/chapters/{chapter_id}/segments/bulk-status")
def api_bulk_update_segment_status(chapter_id: str, req: BulkStatusUpdate):
    update_segments_status_bulk(req.segment_ids, chapter_id, req.status)
    return JSONResponse({"status": "ok"})


@router.post("/segments/bulk-update")
async def api_bulk_update_segments(req: BulkSegmentsUpdate):
    # Same unvalidated-dict-as-SQL-columns hazard as PUT /segments/{segment_id}
    # above (`update_segments_bulk` builds `f"{k} = ?"` from these keys) — reuse
    # the same whitelist, minus text (see BULK_SEGMENT_UPDATE_ALLOWED_FIELDS).
    unknown_fields = set(req.updates) - BULK_SEGMENT_UPDATE_ALLOWED_FIELDS
    if unknown_fields:
        raise HTTPException(status_code=400, detail=f"Unsupported field(s): {', '.join(sorted(unknown_fields))}")
    _validated_audio_status(req.updates)
    _validated_performance_updates(req.updates)

    await anyio.to_thread.run_sync(
        lambda: update_segments_bulk(req.segment_ids, **req.updates)
    )
    return JSONResponse({"status": "ok"})
