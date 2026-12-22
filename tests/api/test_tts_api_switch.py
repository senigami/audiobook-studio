"""#270: the external TTS API is off until switched on; switching on makes a key."""
import importlib
import os

import pytest
from fastapi.testclient import TestClient

DB_PATH = "/tmp/test_tts_api_switch.db"
LAN = ("192.168.1.50", 50000)


@pytest.fixture(autouse=True)
def isolated_db():
    if os.path.exists(DB_PATH):
        os.unlink(DB_PATH)
    os.environ["DB_PATH"] = DB_PATH
    import app.db.core as db_core
    importlib.reload(db_core)
    db_core.init_db()
    from app.db.state import update_settings
    update_settings({"tts_api_enabled": False, "tts_api_key": "", "lan_binding_enabled": False})
    yield
    update_settings({"tts_api_enabled": False, "tts_api_key": "", "lan_binding_enabled": False})
    if os.path.exists(DB_PATH):
        os.unlink(DB_PATH)


@pytest.fixture
def client():
    from app.api.web import app
    return TestClient(app, base_url="http://localhost")


def _settings():
    from app.db.state import get_settings
    return get_settings()


def test_off_by_default_refuses(client):
    assert client.get("/api/v1/tts/engines").status_code == 403


def test_switch_on_generates_key_and_requires_it(client):
    r = client.post("/api/settings", json={"tts_api_enabled": True})
    assert r.status_code == 200
    key = _settings()["tts_api_key"]
    assert len(key) >= 32
    assert r.json()["settings"]["tts_api_key"] == "***"
    assert client.get("/api/v1/tts/engines").status_code == 401
    ok = client.get("/api/v1/tts/engines", headers={"Authorization": f"Bearer {key}"})
    assert ok.status_code != 401 and ok.status_code != 403


def test_switch_off_then_on_keeps_key(client):
    client.post("/api/settings", json={"tts_api_enabled": True})
    key = _settings()["tts_api_key"]
    client.post("/api/settings", json={"tts_api_enabled": False})
    assert client.get("/api/v1/tts/engines", headers={"Authorization": f"Bearer {key}"}).status_code == 403
    client.post("/api/settings", json={"tts_api_enabled": True})
    assert _settings()["tts_api_key"] == key


def test_enabled_with_empty_key_is_refused_not_open(client):
    from app.db.state import update_settings
    update_settings({"tts_api_enabled": True, "tts_api_key": ""})
    assert client.get("/api/v1/tts/engines").status_code == 403


def test_reveal_returns_key_uncached(client):
    client.post("/api/settings", json={"tts_api_enabled": True})
    r = client.get("/api/settings/tts-api-key")
    assert r.status_code == 200
    assert r.json()["key"] == _settings()["tts_api_key"]
    assert "no-store" in r.headers["cache-control"]


def test_regenerate_revokes_old_key(client):
    client.post("/api/settings", json={"tts_api_enabled": True})
    old = _settings()["tts_api_key"]
    new = client.post("/api/settings/tts-api-key/regenerate").json()["key"]
    assert new != old and _settings()["tts_api_key"] == new
    assert client.get("/api/v1/tts/engines", headers={"Authorization": f"Bearer {old}"}).status_code == 401
    assert client.get("/api/v1/tts/engines", headers={"Authorization": f"Bearer {new}"}).status_code not in (401, 403)


def test_client_cannot_set_the_key(client):
    client.post("/api/settings", json={"tts_api_enabled": True, "tts_api_key": "chosen"})
    assert _settings()["tts_api_key"] != "chosen"


def test_lan_client_cannot_reveal_regenerate_or_enable():
    from app.api.web import app
    from app.db.state import update_settings
    update_settings({"lan_binding_enabled": True})
    lan = TestClient(app, base_url="http://localhost", client=LAN)
    assert lan.get("/api/settings/tts-api-key").status_code == 403
    assert lan.post("/api/settings/tts-api-key/regenerate").status_code == 403
    assert lan.post("/api/settings", json={"tts_api_enabled": True}).status_code == 403


def test_existing_install_with_key_stays_enabled():
    from app.db.state_settings import _normalize_settings
    assert _normalize_settings({"tts_api_key": "old"})["tts_api_enabled"] is True
    assert _normalize_settings({"tts_api_key": "old", "tts_api_enabled": False})["tts_api_enabled"] is False
    assert _normalize_settings({})["tts_api_enabled"] is False


def test_key_not_logged(client, caplog):
    import logging
    caplog.set_level(logging.DEBUG)
    client.post("/api/settings", json={"tts_api_enabled": True})
    client.get("/api/settings/tts-api-key")
    key = _settings()["tts_api_key"]
    assert key not in caplog.text


def test_status_endpoint_never_returns_key(client):
    assert client.get("/api/settings/tts-api").json() == {"enabled": False, "has_key": False}
    client.post("/api/settings", json={"tts_api_enabled": True})
    body = client.get("/api/settings/tts-api").json()
    assert body == {"enabled": True, "has_key": True}


def test_install_left_enabled_without_a_key_gets_one_on_reveal(client):
    # Before #270 an enabled API with no key was open; now it is refused, so the
    # first reveal must make a working key instead of handing back an empty one.
    from app.db.state import update_settings
    update_settings({"tts_api_enabled": True, "tts_api_key": ""})
    key = client.get("/api/settings/tts-api-key").json()["key"]
    assert key and key == _settings()["tts_api_key"]
    ok = client.get("/api/v1/tts/engines", headers={"Authorization": f"Bearer {key}"})
    assert ok.status_code not in (401, 403)
    # A second reveal returns the same key; it does not rotate on every read.
    assert client.get("/api/settings/tts-api-key").json()["key"] == key


def test_reveal_while_off_without_a_key_makes_none(client):
    assert client.get("/api/settings/tts-api-key").json()["key"] == ""
    assert _settings()["tts_api_key"] == ""
