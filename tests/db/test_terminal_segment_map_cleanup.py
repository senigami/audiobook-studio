"""#562: a finished job keeps no in-flight entries in its ``active_segments_map``.

The owner's single-line generate finished ``done`` with
``{seg: {"phase": "preparing", "reason_code": "SEGMENT_PENDING"}}`` still stored,
so the editor kept pulsing a line that had rendered fine, even after a reload.
"""
from __future__ import annotations

import time
import uuid

from app.db.models import Job
from app.db.state import get_jobs, put_job, update_job


def _job(status: str = "running") -> str:
    jid = f"job-{uuid.uuid4().hex[:8]}"
    put_job(Job(id=jid, engine="mixed", chapter_file="c.txt", status=status, created_at=time.time()))
    return jid


def test_finishing_a_job_drops_its_preparing_and_rendering_entries():
    jid = _job()
    update_job(jid, active_segments_map={
        "seg-a": {"phase": "preparing", "progress": 0.0, "eta_seconds": None, "reason_code": "SEGMENT_PENDING"},
        "seg-b": {"phase": "rendering", "progress": 0.4, "eta_seconds": 3},
    })

    update_job(jid, status="done", progress=1.0)

    assert get_jobs()[jid].active_segments_map == {}


def test_failed_entries_survive_the_finish():
    jid = _job()
    failed = {"phase": "failed", "progress": 1.0, "eta_seconds": None, "reason_code": "engine_unavailable"}
    update_job(jid, active_segments_map={
        "seg-a": failed,
        "seg-b": {"phase": "preparing", "progress": 0.0, "eta_seconds": None},
    })

    update_job(jid, status="failed", error="boom")

    assert get_jobs()[jid].active_segments_map == {"seg-a": failed}


def test_a_late_forced_write_to_a_finished_job_cannot_bring_back_a_preparing_entry():
    jid = _job()
    update_job(jid, status="done", progress=1.0)

    update_job(jid, force_broadcast=True, active_segments_map={
        "seg-a": {"phase": "preparing", "progress": 0.0, "eta_seconds": None},
    })

    assert not get_jobs()[jid].active_segments_map


def test_a_running_job_keeps_its_live_entries():
    jid = _job()
    live = {"seg-a": {"phase": "preparing", "progress": 0.0, "eta_seconds": None}}

    update_job(jid, active_segments_map=live)

    assert get_jobs()[jid].active_segments_map == live
