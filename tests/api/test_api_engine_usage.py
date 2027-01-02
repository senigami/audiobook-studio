"""GET /api/engines/{id}/usage: the app route over the TTS Server's account usage answer."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from app.engines.errors import EngineUnavailableError
from app.engines.tts_client import TtsServerResponseError

PATH = "app.api.routers.engines_usage.create_voice_bridge"
USAGE = {"version": 1, "used": 2500, "limit": 10000, "unit": "characters", "resets_at": 1_800_000_000.0, "plan": "creator", "fetched_at": 1_799_000_000.0}


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.routers import engines_usage
    from app.api.web import app as fastapi_app

    engines_usage.clear_usage_cache()
    yield TestClient(fastapi_app)
    engines_usage.clear_usage_cache()


def _bridge(**kwargs):
    bridge = MagicMock()
    for name, value in kwargs.items():
        setattr(bridge.engine_account_usage, name, value)
    return bridge


def test_returns_the_engines_usage(client):
    bridge = _bridge(return_value={"engine_id": "cloudy", "usage": USAGE})

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/cloudy/usage")

    assert resp.status_code == 200
    assert resp.json() == {"engine_id": "cloudy", "usage": USAGE}
    bridge.engine_account_usage.assert_called_once_with("cloudy")


def test_an_engine_that_does_not_report_usage_is_a_404(client):
    bridge = _bridge(side_effect=TtsServerResponseError("nope", status_code=404, detail="no"))

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/xtts/usage")

    assert resp.status_code == 404


def test_a_vendor_failure_is_a_quiet_could_not_check(client):
    err = TtsServerResponseError("boom sk_secret Traceback", status_code=502, detail="sk_secret leaked", error_code="usage_unavailable")
    bridge = _bridge(side_effect=err)

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/cloudy/usage")

    assert resp.status_code == 502
    assert resp.json() == {"status": "error", "message": "Could not check the allowance."}


def test_an_unreachable_tts_server_is_a_503(client):
    with patch(PATH, return_value=_bridge(side_effect=EngineUnavailableError("starting"))):
        resp = client.get("/api/engines/cloudy/usage")

    assert resp.status_code == 503
    assert "starting" not in resp.text


def test_an_invalid_engine_id_is_refused_before_any_lookup(client):
    bridge = _bridge(return_value={"usage": USAGE})

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/..%2Fevil/usage")

    assert resp.status_code in (400, 404)
    bridge.engine_account_usage.assert_not_called()


def test_the_answer_is_cached_briefly_and_refresh_asks_again(client):
    bridge = _bridge(return_value={"engine_id": "cloudy", "usage": USAGE})

    with patch(PATH, return_value=bridge):
        client.get("/api/engines/cloudy/usage")
        client.get("/api/engines/cloudy/usage")
        assert bridge.engine_account_usage.call_count == 1
        client.get("/api/engines/cloudy/usage?refresh=true")
        assert bridge.engine_account_usage.call_count == 2


def test_failures_are_not_cached(client):
    bridge = _bridge(side_effect=[TtsServerResponseError("x", status_code=502), {"engine_id": "cloudy", "usage": USAGE}])

    with patch(PATH, return_value=bridge):
        assert client.get("/api/engines/cloudy/usage").status_code == 502
        assert client.get("/api/engines/cloudy/usage").status_code == 200


def test_saving_the_engines_settings_drops_its_cached_usage(client):
    bridge = _bridge(return_value={"engine_id": "cloudy", "usage": USAGE})
    settings_bridge = MagicMock()
    settings_bridge.update_engine_settings.return_value = {"status": "ok"}

    with patch(PATH, return_value=bridge), \
         patch("app.api.routers.engines_registry.create_voice_bridge", return_value=settings_bridge):
        client.get("/api/engines/cloudy/usage")
        client.put("/api/engines/cloudy/settings", json={"api_key": "new"})
        client.get("/api/engines/cloudy/usage")

    assert bridge.engine_account_usage.call_count == 2


def test_an_answer_with_extra_top_level_fields_keeps_only_the_usage(client):
    bridge = _bridge(return_value={"engine_id": "cloudy", "usage": USAGE, "debug": "x"})

    with patch(PATH, return_value=bridge):
        assert client.get("/api/engines/cloudy/usage").json() == {"engine_id": "cloudy", "usage": USAGE}


def test_the_client_asks_the_tts_server_for_usage():
    from app.engines.tts_client import TtsClient

    with patch("app.engines.tts_client.httpx.get") as get:
        get.return_value = MagicMock(status_code=200, json=lambda: {"usage": None})
        assert TtsClient("http://127.0.0.1:7862").get_engine_usage("cloudy") == {"usage": None}

    assert get.call_args.args[0] == "http://127.0.0.1:7862/engines/cloudy/usage"
