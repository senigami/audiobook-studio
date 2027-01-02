import time
from typing import List, Optional
from dataclasses import asdict
from pydantic import BaseModel
from fastapi import APIRouter, Form
from fastapi.responses import JSONResponse
from ...db import get_queue, clear_queue, clear_completed_queue, reorder_queue, remove_from_queue
from ...db.state import get_jobs

from ..ws import broadcast_queue_update

router = APIRouter(prefix="/api", tags=["queue"])
ACTIVE_JOB_STATUSES = {"queued", "waiting_for_resources", "preparing", "running", "finalizing"}
TERMINAL_JOB_STATUSES = {"done", "failed", "cancelled"}
_LIVE_QUEUE_JOB_FIELDS = (
    "progress",
    "status",
    "started_at",
    "updated_at",
    "eta_seconds",
    "segment_ids",
    "engine",
    "kind",
    "custom_title",
    "active_segment_id",
    "active_segment_progress",
    "render_group_count",
    "completed_render_groups",
    "active_render_group_index",
    "total_render_weight",
    "completed_render_weight",
    "active_render_group_weight",
    "grouped_progress",
    "reason_code",
    "active_render_batch_id",
    "active_render_batch_progress",
    "classification",
)


def _merge_live_queue_job(item: dict, job) -> None:
    for field in _LIVE_QUEUE_JOB_FIELDS:
        value = getattr(job, field, None)
        if value is not None:
            item[field] = value



@router.get("/processing_queue")
def api_get_queue():
    from ...db import reconcile_queue_status
    from ...db.reconcile import reconcile_all_chapter_statuses

    # ensure_workers() - Decommissioned for V2
    queue_items = get_queue()
    all_jobs = get_jobs()
    active_jobs = {
        job_id: job
        for job_id, job in all_jobs.items()
        if getattr(job, "status", None) in ACTIVE_JOB_STATUSES
    }
    active_ids = list(active_jobs.keys())
    active_chapter_ids = {
        job.chapter_id
        for job in active_jobs.values()
        if getattr(job, "chapter_id", None)
    }
    terminal_job_statuses = {
        job_id: job.status
        for job_id, job in all_jobs.items()
        if getattr(job, "status", None) in TERMINAL_JOB_STATUSES
    }

    needs_reconcile = any(
        (
            item["status"] in ("queued", "waiting_for_resources", "preparing", "running", "finalizing")
            and (
                item["id"] not in active_ids
                or item["id"] in terminal_job_statuses
            )
        )
        for item in queue_items
    )
    if needs_reconcile:
        reconcile_queue_status(active_ids, terminal_job_statuses)
        reconcile_all_chapter_statuses(active_chapter_ids)
        queue_items = get_queue()

    active_queue_chapter_ids = {
        item["chapter_id"]
        for item in queue_items
        if item.get("chapter_id") and item.get("status") in ACTIVE_JOB_STATUSES
    }

    # Merge live data from state.json for active jobs
    now = time.time()
    for item in queue_items:
        jid = item["id"]
        job = all_jobs.get(jid)
        if job:
            _merge_live_queue_job(item, job)
            # PI6: enrich running/in-flight rows that carry a progress value so
            # the queue hydration snapshot surfaces numeric eta_confidence and
            # contract ETA fields matching what live frames carry.  QUEUED and
            # terminal rows (no progress or no ring state) are left as-is —
            # enrich on a progress-less row is a no-op / could add a meaningless
            # BASE_FLOOR confidence.  sample=False guarantees no mutation of the
            # live ring or monotonic floor.
            item_status = item.get("status")
            item_progress = item.get("progress")
            if (
                item_status in {"running", "preparing", "finalizing"}
                and item_progress is not None
            ):
                try:
                    from ...orchestration.progress.service import get_progress_service  # noqa: PLC0415
                    svc = get_progress_service()
                    svc.enrich(jid, item, sample=False)
                except Exception:
                    pass
    return JSONResponse(queue_items)

@router.get("/processing_queue/interrupted")
def api_get_interrupted_jobs():
    """Jobs a restart interrupted that wait for a resume-or-discard answer."""
    from ...core.boot import startup_recovery_ready
    from ...orchestration.scheduler.orchestrator import create_orchestrator

    # Read the flag first: a list read after a true flag is the final one.
    ready = startup_recovery_ready()
    return JSONResponse(
        {"jobs": create_orchestrator().held_recovery(), "ready": ready}, headers={"Cache-Control": "no-store"},
    )


@router.post("/processing_queue/interrupted/{action}")
def api_answer_interrupted_jobs(action: str):
    from ...orchestration.scheduler.orchestrator import create_orchestrator

    orchestrator = create_orchestrator()
    if action == "resume":
        job_ids = orchestrator.resume_held_recovery()
    elif action == "discard":
        job_ids = orchestrator.discard_held_recovery()
    else:
        return JSONResponse({"status": "error", "message": "Unknown action"}, status_code=404)
    broadcast_queue_update()
    return JSONResponse({"status": "ok", "action": action, "job_ids": job_ids})


@router.delete("/processing_queue")
def api_mass_delete_queue():
    from ...db import get_queue
    from ...db.state import get_jobs, delete_jobs
    from ...orchestration.scheduler.orchestrator import create_orchestrator
    queue_items = get_queue()
    count = len([item for item in queue_items if item['status'] != 'running'])
    # Cancel every active job through the orchestrator before its row goes
    # (#509). Deleting the row alone left the job running, and when it ended
    # nothing moved its chapter out of 'processing'. The cancel publishes the
    # terminal state, so a running row ends 'cancelled' and is cleared below.
    orchestrator = create_orchestrator()
    for item in queue_items:
        if item['status'] in ACTIVE_JOB_STATUSES:
            orchestrator.cancel(item['id'])
    clear_queue()
    # Clear all non-running jobs from in-memory state too
    jobs = get_jobs()
    to_del = [jid for jid, j in jobs.items() if j.status in ('queued', 'waiting_for_resources', 'done', 'failed', 'cancelled')]
    delete_jobs(to_del)
    broadcast_queue_update()
    return JSONResponse({"status": "ok", "message": "processes stopped", "cleared": count})

@router.post("/processing_queue/clear")
def api_clear_queue_route():
    clear_queue()
    broadcast_queue_update()
    return JSONResponse({"status": "ok"})

@router.post("/processing_queue/clear_completed")
def api_clear_completed():
    from ...db.state import get_jobs, delete_jobs
    count = clear_completed_queue()
    # Also clear from state.json
    jobs = get_jobs()
    to_del = [jid for jid, j in jobs.items() if j.status in ('done', 'failed', 'cancelled')]
    delete_jobs(to_del)
    broadcast_queue_update()
    return JSONResponse({"status": "ok", "cleared": count})

class ReorderRequest(BaseModel):
    queue_ids: List[str]

@router.put("/processing_queue/reorder")
def api_reorder_queue_route(request: ReorderRequest):
    reorder_queue(request.queue_ids)
    # sync_memory_queue() - Decommissioned for V2
    broadcast_queue_update()
    return JSONResponse({"status": "ok"})

@router.delete("/processing_queue/{queue_id}")
def api_delete_queue_item(queue_id: str):
    # Cancel if running
    from ...orchestration.scheduler.orchestrator import create_orchestrator
    orchestrator = create_orchestrator()
    if not orchestrator.cancel(queue_id):
        from ...db.state import get_jobs, update_job
        jobs = get_jobs()
        if queue_id in jobs:
            update_job(queue_id, status="cancelled", force_broadcast=True)
    # Remove from DB
    remove_from_queue(queue_id)
    # Remove from live state memory
    from ...db.state import delete_jobs
    delete_jobs([queue_id])
    broadcast_queue_update()
    return JSONResponse({"status": "ok"})
