import logging
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from ...db.chapter_locks import CHAPTER_BUSY_MESSAGE, ChapterLockHeldError
from ...db.segment_contiguity import OUT_OF_STEP_MESSAGE, ContiguityViolation
from ...domain.chapters.performance_schema import PerformanceDataValidationError
from ...domain.chapters.facade import (
    get_script_view_payload,
    save_script_assignments,
    get_resync_preview,
    compact_script_view,
    RevisionMismatch,
    MergeChunkLimitExceeded,
)

from .chapters_models import (
    ResyncPreviewResponse, ResyncPreviewRequest,
    ScriptAssignmentsUpdate,
    ScriptViewResponse, CompactionRequest
)

logger = logging.getLogger(__name__)

router = APIRouter()


def _assignment_dict(model) -> dict:
    """Dump an assignment, keeping performance_data only when the client sent it.

    An omitted key means "leave the line's annotation alone"; dumping the
    model default (None) would instead clear every cue under a voice paint.
    """
    data = model.model_dump()
    if "performance_data" not in model.model_fields_set:
        data.pop("performance_data", None)
    # Likewise basis: sent-as-null means "nobody knows", omitted means a person.
    if "basis" not in model.model_fields_set:
        data.pop("basis", None)
    if data.get("needs_review") is None:
        data.pop("needs_review", None)
    return data


@router.get("/chapters/{chapter_id}/script-view")
def api_get_script_view(chapter_id: str):
    try:
        return JSONResponse(get_script_view_payload(chapter_id))
    except KeyError:
        return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
    except Exception as e:
        logger.error(f"Script view payload failed for {chapter_id}: {e}", exc_info=True)
        return JSONResponse({"status": "error", "message": "Internal server error during script view fetch"}, status_code=500)


@router.post("/chapters/{chapter_id}/source-text/preview", response_model=ResyncPreviewResponse)
def api_get_resync_preview(chapter_id: str, payload: ResyncPreviewRequest):
    try:
        return JSONResponse(get_resync_preview(chapter_id, payload.text_content))
    except KeyError:
        return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
    except Exception as e:
        logger.error(f"Error generating resync preview: {e}")
        return JSONResponse({"status": "error", "message": "Internal server error during resync preview"}, status_code=500)


@router.put("/chapters/{chapter_id}/script-view/assignments", response_model=ScriptViewResponse)
def api_save_script_assignments(chapter_id: str, payload: ScriptAssignmentsUpdate):
    try:
        data = save_script_assignments(
            chapter_id,
            assignments=[_assignment_dict(a) for a in payload.assignments],
            range_assignments=[_assignment_dict(a) for a in payload.range_assignments],
            base_revision_id=payload.base_revision_id
        )
        return JSONResponse(data)
    except RevisionMismatch as exc:
        return JSONResponse(
            {
                "status": "error",
                "message": "Chapter script view was updated by someone else. Reload before saving again.",
                "expected_base_revision_id": exc.expected_revision_id,
                "base_revision_id": exc.actual_revision_id,
            },
            status_code=409,
        )
    except PerformanceDataValidationError as exc:
        return JSONResponse({"status": "error", "message": f"Invalid performance_data: {exc}"}, status_code=400)
    except ContiguityViolation:
        return JSONResponse({"status": "error", "message": OUT_OF_STEP_MESSAGE}, status_code=409)
    except ChapterLockHeldError:
        return JSONResponse({"status": "error", "message": CHAPTER_BUSY_MESSAGE}, status_code=409)
    except KeyError:
        return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
    except Exception as e:
        logger.error(f"Failed to save script view for chapter {chapter_id}: {e}", exc_info=True)
        return JSONResponse({"status": "error", "message": "Internal server error during script save"}, status_code=500)


@router.post("/chapters/{chapter_id}/script-view/compact", response_model=ScriptViewResponse)
def api_compact_script_view(chapter_id: str, payload: CompactionRequest):
    try:
        data = compact_script_view(
            chapter_id,
            base_revision_id=payload.base_revision_id
        )
        return JSONResponse(data)
    except RevisionMismatch as exc:
        return JSONResponse(
            {
                "status": "error",
                "message": "Chapter script view was updated by someone else. Reload before compacting.",
                "expected_base_revision_id": exc.expected_revision_id,
                "base_revision_id": exc.actual_revision_id,
            },
            status_code=409,
        )
    except ContiguityViolation:
        return JSONResponse({"status": "error", "message": OUT_OF_STEP_MESSAGE}, status_code=409)
    except ChapterLockHeldError:
        return JSONResponse({"status": "error", "message": CHAPTER_BUSY_MESSAGE}, status_code=409)
    except KeyError:
        return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
    except MergeChunkLimitExceeded as exc:
        return JSONResponse(
            {
                "status": "error",
                "message": str(exc),
                "left_segment_id": exc.left_id,
                "right_segment_id": exc.right_id,
            },
            status_code=422,
        )
    except Exception as e:
        logger.error(f"Failed to compact script view for chapter {chapter_id}: {e}", exc_info=True)
        return JSONResponse({"status": "error", "message": "Internal server error during compaction"}, status_code=500)
