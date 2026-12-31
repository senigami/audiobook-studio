"""Bulk job removal from state.json: delete, clear and per-chapter purge.

Split out of ``state_jobs`` (#529) to keep that module under the size limit;
``app.db.state`` re-exports these names unchanged.
"""
import logging

from .state_helpers import _STATE_LOCK, _load_state_for_update_no_lock, _commit_state_no_lock

logger = logging.getLogger(__name__)


def delete_jobs(job_ids: list[str]) -> None:
    with _STATE_LOCK:
        state = _load_state_for_update_no_lock()
        jobs = state.get("jobs", {})
        for jid in job_ids:
            if jid in jobs:
                del jobs[jid]
        _commit_state_no_lock(state)
    # #336: the terminal latch is NOT cleared here. It outlives the row so a
    # late terminal publish cannot recreate a deleted job; a re-entry
    # (queued/preparing) is what lifts it.


def clear_all_jobs() -> None:
    with _STATE_LOCK:
        state = _load_state_for_update_no_lock()
        state["jobs"] = {}
        _commit_state_no_lock(state)
    from ..api.ws import clear_terminal_latch
    clear_terminal_latch()


def purge_jobs_for_chapter(chapter_id: str) -> None:
    """Removes all existing jobs for a specific chapter from the state."""
    with _STATE_LOCK:
        state = _load_state_for_update_no_lock()
        jobs = state.get("jobs", {})
        to_delete = [jid for jid, jdata in jobs.items() if jdata.get("chapter_id") == chapter_id]
        if to_delete:
            for jid in to_delete:
                del jobs[jid]
            _commit_state_no_lock(state)
            logger.debug("Purged %s stale jobs for chapter %s", len(to_delete), chapter_id)
