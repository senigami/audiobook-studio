"""GET /api/engines/{id}/voices: the app route over the TTS Server's stock voice list."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from app.engines.errors import EngineUnavailableError
from app.engines.tts_client import TtsServerResponseError

PATH = "app.api.routers.engines_voices.create_voice_bridge"
VOICES = [{"id": "v1", "name": "Rachel", "labels": {}, "preview_url": None, "category": "premade"}]


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.routers import engines_voices
    from app.api.web import app as fastapi_app

    engines_voices.clear_voice_cache()
    yield TestClient(fastapi_app)
    engines_voices.clear_voice_cache()


def _bridge(**kwargs):
    bridge = MagicMock()
    for name, value in kwargs.items():
        setattr(bridge.list_engine_voices, name, value)
    return bridge


def test_returns_the_engines_voices(client):
    bridge = _bridge(return_value={"engine_id": "elevenlabs", "voices": VOICES})

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/elevenlabs/voices")

    assert resp.status_code == 200
    assert resp.json() == {"engine_id": "elevenlabs", "voices": VOICES}
    bridge.list_engine_voices.assert_called_once_with("elevenlabs")


def test_an_engine_without_stock_voices_is_a_clear_404(client):
    bridge = _bridge(side_effect=TtsServerResponseError("nope", status_code=404, detail="This engine does not offer stock voices."))

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/xtts/voices")

    assert resp.status_code == 404
    assert "does not offer stock voices" in resp.json()["message"]


def test_a_failing_engine_gives_a_fixed_502(client):
    err = TtsServerResponseError("boom sk_secret", status_code=502, detail="sk_secret leaked", error_code="voices_unavailable", server_message="The engine could not list its voices.")
    bridge = _bridge(side_effect=err)

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/elevenlabs/voices")

    assert resp.status_code == 502
    assert "sk_secret" not in resp.text
    assert "could not list its voices" in resp.json()["message"]


def test_an_unreachable_tts_server_is_a_503(client):
    bridge = _bridge(side_effect=EngineUnavailableError("starting"))

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/elevenlabs/voices")

    assert resp.status_code == 503


def test_an_invalid_engine_id_is_refused_before_any_lookup(client):
    bridge = _bridge(return_value={"voices": []})

    with patch(PATH, return_value=bridge):
        resp = client.get("/api/engines/..%2Fevil/voices")

    assert resp.status_code in (400, 404)
    bridge.list_engine_voices.assert_not_called()


def test_the_list_is_cached_briefly_and_refreshable(client):
    bridge = _bridge(return_value={"engine_id": "elevenlabs", "voices": VOICES})

    with patch(PATH, return_value=bridge):
        client.get("/api/engines/elevenlabs/voices")
        client.get("/api/engines/elevenlabs/voices")
        assert bridge.list_engine_voices.call_count == 1
        client.get("/api/engines/elevenlabs/voices?refresh=true")
        assert bridge.list_engine_voices.call_count == 2


def test_failures_are_not_cached(client):
    bridge = _bridge(side_effect=[TtsServerResponseError("x", status_code=502), {"engine_id": "e", "voices": VOICES}])

    with patch(PATH, return_value=bridge):
        assert client.get("/api/engines/elevenlabs/voices").status_code == 502
        assert client.get("/api/engines/elevenlabs/voices").status_code == 200


def test_saving_the_engines_settings_drops_its_cached_voices(client):
    bridge = _bridge(return_value={"engine_id": "elevenlabs", "voices": VOICES})
    settings_bridge = MagicMock()
    settings_bridge.update_engine_settings.return_value = {"status": "ok"}

    with patch(PATH, return_value=bridge), \
         patch("app.api.routers.engines_registry.create_voice_bridge", return_value=settings_bridge):
        client.get("/api/engines/elevenlabs/voices")
        client.put("/api/engines/elevenlabs/settings", json={"elevenlabs_api_key": "new"})
        client.get("/api/engines/elevenlabs/voices")

    assert bridge.list_engine_voices.call_count == 2


def test_the_client_asks_the_tts_server_for_voices():
    from app.engines.tts_client import TtsClient

    with patch("app.engines.tts_client.httpx.get") as get:
        get.return_value = MagicMock(status_code=200, json=lambda: {"voices": []})
        assert TtsClient("http://127.0.0.1:7862").get_engine_voices("elevenlabs") == {"voices": []}

    assert get.call_args.args[0] == "http://127.0.0.1:7862/engines/elevenlabs/voices"


def test_a_fetch_started_before_a_settings_save_does_not_refill_the_cache(client):
    settings_bridge = MagicMock()
    settings_bridge.update_engine_settings.return_value = {"status": "ok"}
    bridge = MagicMock()
    calls = []

    def slow_fetch(engine_id):
        calls.append(engine_id)
        if len(calls) == 1:
            # The settings save lands while the first (old-key) fetch is in flight.
            with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=settings_bridge):
                client.put("/api/engines/elevenlabs/settings", json={"elevenlabs_api_key": "new"})
        return {"engine_id": engine_id, "voices": VOICES}

    bridge.list_engine_voices.side_effect = slow_fetch

    with patch(PATH, return_value=bridge):
        client.get("/api/engines/elevenlabs/voices")
        client.get("/api/engines/elevenlabs/voices")

    assert len(calls) == 2
