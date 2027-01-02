"""#807: a queue.items frame that carries an estimate says when it was made.

Mock boundary (R2): only the websocket broadcaster is a fake; the real
ProgressService and event builders run against the isolated test database.
"""
from __future__ import annotations

import time

from app.db.state import clear_all_jobs
from app.orchestration.progress.service import (
    ProgressService,
    estimate_eta_seconds,
    reconcile_work_item,
)


def test_queue_frame_dates_its_estimate_and_only_its_estimate():
    frames: list[dict] = []
    service = ProgressService(
        reconcile_fn=reconcile_work_item,
        eta_fn=estimate_eta_seconds,
        broadcaster=lambda *, payload, channel="jobs": frames.append(payload),
    )
    clear_all_jobs()
    started = time.time() - 20

    service.publish(job_id="j", status="queued")
    service.publish(job_id="j", status="running", progress=0.25, eta_seconds=5, started_at=started)

    queue = [f["payload"] for f in frames if f.get("eventKind") == "queue_item_status"]
    assert queue[-1]["etaSeconds"] is not None
    assert started < queue[-1]["etaUpdatedAt"] <= time.time()
    assert queue[0]["etaSeconds"] is None
    assert "etaUpdatedAt" not in queue[0]
    # `updatedAt` would be read as the row's update time by the client.
    assert "updatedAt" not in queue[-1]
    clear_all_jobs()
