"""Queue-level controls for pausing, resuming and cancelling all jobs."""
from __future__ import annotations
from fastapi import APIRouter
from fastapi.responses import JSONResponse
from ...orchestration.scheduler.resources import set_paused
from ...orchestration.scheduler.orchestrator import create_orchestrator
from ..ws import broadcast_pause_state, broadcast_queue_update

router = APIRouter(tags=["generation"])


@router.post("/generation/pause")
def pause_queue():
    set_paused(True)
    broadcast_pause_state(True)
    return JSONResponse({"status": "ok"})

@router.post("/generation/resume")
def resume_queue():
    set_paused(False)
    broadcast_pause_state(False)
    create_orchestrator().resume_parked()
    return JSONResponse({"status": "ok"})

@router.post("/generation/cancel-all")
def cancel_pending():
    from ...db.state import get_jobs, delete_jobs
    from ...db import clear_queue

    # 1. Cancel in orchestrator
    orchestrator = create_orchestrator()
    jobs = get_jobs()
    for jid in jobs.keys():
        orchestrator.cancel(jid)

    # 2. Clear state.json
    jobs = get_jobs()
    delete_jobs(list(jobs.keys()))

    # 3. Clear DB processing_queue
    clear_queue()

    # 4. Notify UI
    broadcast_queue_update()

    return JSONResponse({"status": "ok", "message": "processes stopped"})
