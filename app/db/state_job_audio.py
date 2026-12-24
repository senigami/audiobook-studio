"""Finished-audio lookup for the job-to-queue sync in ``update_job`` (#529).

``update_job`` records a finished job's audio length on its queue row. The
length comes from ffprobe, a subprocess, so it is measured before the state
lock is taken: one long chapter must not stall every other job update.
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, Optional

from ..utils.subprocess_utils import probe_audio_duration
from .state_helpers import _STATE_LOCK, _load_state_no_lock

logger = logging.getLogger(__name__)


def done_audio_target(job: Dict[str, Any], updates: Dict[str, Any]) -> tuple[Optional[str], Optional[Path]]:
    """The output file a job finishing with ``updates`` names, and its resolved path.

    Returns ``(output_file, path)``; ``path`` is None when the file cannot be
    resolved or is not on disk.
    """
    output_file = updates.get("output_mp3", job.get("output_mp3"))
    if not output_file:
        output_file = updates.get("output_wav", job.get("output_wav"))
    project_id = updates.get("project_id", job.get("project_id"))
    chapter_id = job.get("chapter_id")
    if not (output_file and project_id and chapter_id):
        return output_file, None
    from ..core.config import resolve_chapter_asset_path  # noqa: PLC0415
    asset_type = "segment" if job.get("segment_ids") else "audio"
    full_audio_path = resolve_chapter_asset_path(project_id, chapter_id, asset_type, filename=output_file)
    if full_audio_path and full_audio_path.exists():
        return output_file, full_audio_path
    return output_file, None


def probe_length(path: Optional[Path], output_file: Optional[str]) -> float:
    """Audio length in seconds, 0.0 when unknown."""
    if path is None:
        return 0.0
    try:
        return probe_audio_duration(path)
    except Exception:
        logger.warning("Could not get duration for %s", output_file, exc_info=True)
        return 0.0


def probe_done_audio_before_lock(job_id: str, updates: Dict[str, Any], force_broadcast: bool):
    """Measure a finishing job's audio before ``update_job`` takes the lock.

    Returns ``(path, seconds)`` for the file the update would record, or None
    when this update does not finish the job or names no file on disk. The
    lock is held only to read the job record.
    """
    with _STATE_LOCK:
        current = _load_state_no_lock().get("jobs", {}).get(job_id)
        current = dict(current) if current else None
    if not current:
        return None
    target_status = updates.get("status") or current.get("status")
    if target_status != "done":
        return None
    if not ("status" in updates or "started_at" in updates or force_broadcast):
        return None
    output_file, path = done_audio_target(current, updates)
    if path is None:
        return None
    return path, probe_length(path, output_file)
