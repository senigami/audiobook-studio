"""Pausing the queue reaches every open tab, and paused time is not counted as
render time in the chapter's observed ETA."""
from __future__ import annotations

import time
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.db.models import Job
from app.db.state import get_jobs, put_job, update_job
from app.orchestration.scheduler import resources

ROUTE = "app.api.routers.generation_queue"


@pytest.fixture(autouse=True)
def unpaused(monkeypatch):
    monkeypatch.setattr(resources, "_pause_intervals", [])
    resources.set_paused(False)
    yield
    resources.set_paused(False)


def test_pause_and_resume_are_broadcast():
    client = TestClient(app)
    with patch(f"{ROUTE}.broadcast_pause_state") as broadcast, \
         patch(f"{ROUTE}.create_orchestrator", return_value=MagicMock()):
        assert client.post("/api/generation/pause").status_code == 200
        assert client.post("/api/generation/resume").status_code == 200

    assert [call.args for call in broadcast.call_args_list] == [(True,), (False,)]


def test_observed_eta_leaves_paused_time_out(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(time, "time", lambda: clock[0])
    put_job(Job(id="j-pause", engine="mixed", status="running", created_at=1000.0, started_at=1000.0))

    clock[0] = 1010.0
    resources.set_paused(True)
    clock[0] = 1610.0
    resources.set_paused(False)
    clock[0] = 1620.0
    update_job("j-pause", progress=0.5)

    # 20 s of rendering for half the chapter, not 620 s.
    assert get_jobs()["j-pause"].eta_seconds == 20


def test_paused_seconds_stay_inside_the_window(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(time, "time", lambda: clock[0])
    resources.set_paused(True)
    clock[0] = 1100.0

    # Still paused, and the window opened after the pause began.
    assert resources.paused_seconds_between(1050.0, 1100.0) == 50.0
    assert resources.paused_seconds_between(900.0, 950.0) == 0.0
