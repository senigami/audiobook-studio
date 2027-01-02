"""Outside apps: the last requests are listed, without the text or the key."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.api import tts_request_log
from app.api.web import app
from app.db.state import update_settings

SECRET_KEY = "listing-test-key"


@pytest.fixture
def client(monkeypatch):
    from app.core import security

    # A limiter of its own, so these requests never use up another test's allowance.
    monkeypatch.setattr(security, "_limiter", security.SimpleRateLimiter(requests_per_minute=1000))
    tts_request_log.clear_recent_requests()
    update_settings({"tts_api_enabled": True, "tts_api_key": SECRET_KEY, "lan_binding_enabled": False})
    yield TestClient(app, base_url="http://localhost")
    tts_request_log.clear_recent_requests()
    update_settings({"tts_api_enabled": False})


def _listed(client) -> list[dict]:
    response = client.get("/api/settings/tts-api/requests")
    assert response.status_code == 200
    body = response.json()
    assert body["version"] == 1
    return body["requests"]


def test_a_refused_request_is_listed_with_who_asked_and_what_came_back(client):
    client.get("/api/v1/tts/engines", headers={"Authorization": "Bearer wrong", "User-Agent": "reader-app/2.1 (linux)"})

    [entry] = _listed(client)

    assert entry["app"] == "reader-app/2.1"
    assert entry["client"] == "testclient"
    assert (entry["method"], entry["path"], entry["status"], entry["result"]) == ("GET", "/api/v1/tts/engines", 401, "wrong_key")
    assert isinstance(entry["duration_ms"], int) and entry["duration_ms"] >= 0
    assert entry["at"] > 0


def test_the_list_never_holds_the_text_the_query_or_the_key(client, monkeypatch):
    from app.orchestration.scheduler.orchestrator import TaskOrchestrator

    monkeypatch.setattr(TaskOrchestrator, "submit", lambda self, task: None)
    text = "PRIVATE MANUSCRIPT LINE " * 30
    response = client.post(
        "/api/v1/tts/synthesize?note=PRIVATE-QUERY",
        json={"engine_id": "xtts", "text": text},
        headers={"Authorization": f"Bearer {SECRET_KEY}"},
    )
    assert response.status_code == 200

    listed = _listed(client)

    assert [(e["path"], e["result"]) for e in listed] == [("/api/v1/tts/synthesize", "ok")]
    dumped = json.dumps(listed)
    assert "PRIVATE" not in dumped
    assert SECRET_KEY not in dumped


def test_newest_comes_first_and_only_the_last_fifty_are_kept(client):
    for index in range(tts_request_log.MAX_RECENT_REQUESTS + 5):
        client.get(f"/api/v1/tts/jobs/job-{index}", headers={"Authorization": f"Bearer {SECRET_KEY}"})

    listed = _listed(client)

    assert len(listed) == tts_request_log.MAX_RECENT_REQUESTS
    assert listed[0]["path"] == f"/api/v1/tts/jobs/job-{tts_request_log.MAX_RECENT_REQUESTS + 4}"
    assert listed[0]["result"] == "bad_request"
    assert listed[-1]["path"] == "/api/v1/tts/jobs/job-5"


def test_a_very_long_path_is_cut_short_so_the_list_stays_small(client):
    client.get("/api/v1/tts/jobs/" + "x" * 5000, headers={"Authorization": "Bearer wrong"})

    [entry] = _listed(client)

    assert len(entry["path"]) == tts_request_log.MAX_PATH_LENGTH
    assert entry["path"].startswith("/api/v1/tts/jobs/xxx")


def test_a_request_while_outside_apps_is_off_is_listed_as_refused(client):
    update_settings({"tts_api_enabled": False})

    client.get("/api/v1/tts/engines", headers={"User-Agent": "curl/8.4"})

    assert [(e["app"], e["status"], e["result"]) for e in _listed(client)] == [("curl/8.4", 403, "refused")]


def test_the_panes_own_status_check_is_named_as_such(client):
    client.get("/api/v1/tts/engines", headers={"X-Studio-Status-Check": "1", "User-Agent": "Mozilla/5.0 (Macintosh)"})

    assert _listed(client)[0]["app"] == "Studio status check"


@pytest.mark.parametrize("agent, expected", [
    (None, "Unknown app"),
    ("", "Unknown app"),
    ("python-requests/2.31.0", "python-requests/2.31.0"),
    ("a" * 200, "a" * 60),
    ("bad\x00\x1bname/1 rest", "badname/1"),
])
def test_an_app_is_named_by_the_first_product_in_its_user_agent(agent, expected):
    assert tts_request_log.app_label(agent) == expected


@pytest.mark.parametrize("status, result", [
    (200, "ok"), (202, "ok"), (401, "wrong_key"), (403, "refused"), (429, "rate_limited"),
    (404, "bad_request"), (422, "bad_request"), (500, "failed"), (504, "failed"),
])
def test_each_answer_has_a_plain_result(status, result):
    assert tts_request_log.result_for_status(status) == result
