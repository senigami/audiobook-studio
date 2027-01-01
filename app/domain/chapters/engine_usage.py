"""Whether an engine has lines waiting to be read."""

from __future__ import annotations

from app.db.chapters import get_chapter
from app.db.projects import get_project
from app.db.queue import get_queue
from app.db.state_jobs import get_jobs
from app.db.state_settings import get_settings
from app.domain.chunk_groups import default_voice_profile, load_chunk_segments, rows_as_groups

_PENDING = frozenset({"queued", "waiting_for_resources", "preparing", "running", "finalizing"})
_VOICE_KINDS = frozenset({"voice_build", "voice_test", "voice_ab_test"})


def _voice_job_uses(engine_id: str, job) -> bool:
    from app.db.speakers_settings import get_profile_engine  # noqa: PLC0415

    voice_engine = get_profile_engine(job.speaker_profile) if job and job.speaker_profile else ""
    # An engine that cannot be named may well be this one.
    return not voice_engine or voice_engine == engine_id


def _api_job_waits_for(engine_id: str) -> bool:
    """Long requests from the TTS API have no queue row; the orchestrator holds them."""
    from app.orchestration.scheduler.orchestrator import create_orchestrator  # noqa: PLC0415

    return any(
        getattr(task, "source", None) == "api" and getattr(task, "engine_id", None) == engine_id
        for task in create_orchestrator().unfinished_tasks()
    )


def engine_has_pending_work(engine_id: str) -> bool:
    """True while any queued or running job would read a line with this engine."""
    jobs = get_jobs()
    for row in get_queue():
        if row.get("status") not in _PENDING:
            continue
        kind = row.get("kind")
        if kind == "assembly":
            continue  # joins finished audio; no engine reads anything
        job = jobs.get(row["id"])
        if kind in _VOICE_KINDS:
            if _voice_job_uses(engine_id, job):
                return True
            continue
        chapter_id = row.get("chapter_id")
        if not chapter_id:
            return True  # no lines to look at, so it may well be this engine
        # The voice picked when the job was queued wins, as it does in the render.
        default = default_voice_profile(
            job.speaker_profile if job else None,
            get_chapter(chapter_id) or {},
            get_project(row.get("project_id")) or {},
            get_settings(),
        )
        if any(group["engine"] == engine_id for group in rows_as_groups(load_chunk_segments(chapter_id), default)):
            return True
    return _api_job_waits_for(engine_id)
