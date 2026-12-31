"""Whether an engine has lines waiting to be read."""

from __future__ import annotations

from app.db.chapters import get_chapter
from app.db.projects import get_project
from app.db.queue import get_queue
from app.db.state_jobs import get_jobs
from app.db.state_settings import get_settings
from app.domain.chunk_groups import default_voice_profile, load_chunk_segments, rows_as_groups

_PENDING = frozenset({"queued", "waiting_for_resources", "preparing", "running", "finalizing"})


def engine_has_pending_work(engine_id: str) -> bool:
    """True while any queued or running job would read a line with this engine."""
    jobs = get_jobs()
    for row in get_queue():
        if row.get("status") not in _PENDING:
            continue
        chapter_id = row.get("chapter_id")
        if not chapter_id:
            return True  # no lines to look at, so it may well be this engine
        job = jobs.get(row["id"])
        # The voice picked when the job was queued wins, as it does in the render.
        default = default_voice_profile(
            job.speaker_profile if job else None,
            get_chapter(chapter_id) or {},
            get_project(row.get("project_id")) or {},
            get_settings(),
        )
        if any(group["engine"] == engine_id for group in rows_as_groups(load_chunk_segments(chapter_id), default)):
            return True
    return False
