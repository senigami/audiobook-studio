import logging
from typing import Iterable, List

from ...db import list_chapters
from ...db.state import get_jobs, update_job

logger = logging.getLogger(__name__)

_ACTIVE_STATUSES = {"queued", "waiting_for_resources", "preparing", "running", "finalizing"}


def active_job_ids_for_chapters(chapter_ids: Iterable[str], project_id: str | None = None) -> List[str]:
    """Ids of queued or running jobs that belong to any of the given chapters (or project)."""
    wanted = set(chapter_ids)
    matched = []
    for jid, job in get_jobs().items():
        if getattr(job, "status", None) not in _ACTIVE_STATUSES:
            continue
        in_chapter = getattr(job, "chapter_id", None) in wanted or getattr(job, "chapter_file", None) in wanted
        in_project = project_id is not None and getattr(job, "project_id", None) == project_id
        if in_chapter or in_project:
            matched.append(jid)
    return matched


def chapter_ids_with_active_jobs(chapter_ids: Iterable[str]) -> set[str]:
    wanted = set(chapter_ids)
    busy = set()
    for job in get_jobs().values():
        # A job that is still cancelling can write to the chapter until it stops.
        if getattr(job, "status", None) not in _ACTIVE_STATUSES | {"cancelling"}:
            continue
        busy.update({getattr(job, "chapter_id", None), getattr(job, "chapter_file", None)} & wanted)
    return busy


def cancel_jobs_for_chapters(chapter_ids: Iterable[str], project_id: str | None = None) -> List[str]:
    """Cancel active jobs for the chapters (or project) the same way the chapter reset route does."""
    from ...orchestration.scheduler.orchestrator import create_orchestrator

    job_ids = active_job_ids_for_chapters(chapter_ids, project_id)
    if not job_ids:
        return job_ids
    orchestrator = create_orchestrator()
    for jid in job_ids:
        if not orchestrator.cancel(jid):
            update_job(jid, status="cancelled", log="Cancelled because its project or chapter was deleted.")
    return job_ids


def cancel_jobs_for_project(project_id: str) -> List[str]:
    chapter_ids = [c["id"] for c in list_chapters(project_id)]
    return cancel_jobs_for_chapters(chapter_ids, project_id)
