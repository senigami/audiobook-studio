"""Security tests for the Hugging Face access-token setting (S1 redaction).

Mirrors ``test_api_key_security.py``'s coverage for ``tts_api_key`` — the HF
token is stored via the exact same generic ``_SECRET_FIELDS`` mechanism in
``app/api/routers/system.py``, so it must never be returned in plain text and
never overwritten by round-tripping the redacted sentinel.
"""
import importlib
import os

import pytest
from unittest.mock import patch

@pytest.fixture(autouse=True)
def isolated_db(tmp_path):
    DB_PATH = str(tmp_path / "test_hf_token_security.db")
    if os.path.exists(DB_PATH):
        os.unlink(DB_PATH)
    os.environ["DB_PATH"] = DB_PATH

    import app.db.core as db_core
    importlib.reload(db_core)
    db_core.init_db()

    yield

    if os.path.exists(DB_PATH):
        os.unlink(DB_PATH)


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


def _set_hf_token(token: str):
    from app.db.state import update_settings
    update_settings({"huggingface_token": token})


class TestHomeRedaction:
    def test_token_is_redacted_when_set(self, client):
        _set_hf_token("super-secret-hf-token")

        with patch("app.api.routers.system._build_runtime_services", return_value=[]), \
             patch("app.api.routers.system.get_voices_dir"):
            resp = client.get("/api/home")

        assert resp.status_code == 200
        settings = resp.json().get("settings", {})
        assert settings.get("huggingface_token") == "***"
        assert "super-secret-hf-token" not in resp.text

    # NOTE: an empty-string/not-set case was intentionally not duplicated here.
    # huggingface_token and tts_api_key share the exact same generic
    # `_SECRET_FIELDS` redaction loop in app/api/routers/system.py (no
    # per-key branching), and test_api_key_security.py::test_key_is_empty_string_when_not_set
    # already exercises that shared "" branch; this file's
    # test_token_is_redacted_when_set above already proves huggingface_token
    # itself is a member of _SECRET_FIELDS.


class TestSettingsEndpointRedaction:
    def test_settings_response_redacts_token(self, client):
        _set_hf_token("another-hf-secret")
        resp = client.post(
            "/api/settings",
            json={"safe_mode": False},
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 200
        settings = resp.json().get("settings", {})
        assert settings.get("huggingface_token") == "***"
        assert "another-hf-secret" not in resp.text

    def test_posting_redacted_sentinel_does_not_overwrite_real_token(self, client):
        _set_hf_token("real-hf-token-value")

        resp = client.post(
            "/api/settings",
            json={"huggingface_token": "***"},
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 200

        from app.db.state import get_settings
        assert get_settings().get("huggingface_token") == "real-hf-token-value"

    def test_posting_new_token_value_is_accepted(self, client):
        _set_hf_token("old-hf-token")
        resp = client.post(
            "/api/settings",
            json={"huggingface_token": "new-hf-token"},
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 200

        from app.db.state import get_settings
        assert get_settings().get("huggingface_token") == "new-hf-token"


class _LeakyHub:
    """A Hub client whose every failure quotes the credential, as an HTTP error can."""

    def __getattr__(self, name):
        def _fail(*args, **kwargs):
            raise RuntimeError(f"401 for url; Authorization: Bearer {FAKE_TOKEN}")

        return _fail


FAKE_TOKEN = "hf_FAKEfakeFAKEfake0123456789"


class TestTokenNeverLeaks:
    @pytest.mark.parametrize(("method", "url", "kwargs"), [
        ("get", "/api/voices/huggingface/search", {}),
        ("get", "/api/voices/huggingface/inspect", {"params": {"hub_id": "a/b"}}),
        ("post", "/api/voices/huggingface/import", {"json": {"hub_id": "a/b", "consent": True}}),
        ("post", "/api/voices/huggingface/upload/preview", {"json": {"hub_id": "a/b", "voice_id": "v"}}),
        ("post", "/api/voices/huggingface/upload", {"json": {"hub_id": "a/b", "voice_id": "v", "consent": True}}),
        # Pasted into the repo field by mistake: the refusal must not repeat it.
        ("get", "/api/voices/huggingface/inspect", {"params": {"hub_id": FAKE_TOKEN}}),
        ("post", "/api/voices/huggingface/upload", {"json": {"hub_id": FAKE_TOKEN, "voice_id": "v", "consent": True}}),
    ])
    def test_no_response_or_log_line_contains_the_token(self, client, monkeypatch, tmp_path, caplog, method, url, kwargs):
        from pathlib import Path

        from app.api.routers import voices_huggingface

        _set_hf_token(FAKE_TOKEN)
        monkeypatch.setattr(voices_huggingface, "_client", _LeakyHub)
        monkeypatch.setattr(voices_huggingface, "find_voice_dir_by_id", lambda *_: Path(tmp_path))
        monkeypatch.setattr(voices_huggingface, "export_hub_voice", lambda *_: {"bundle_path": str(tmp_path / "v.zip")})
        monkeypatch.setattr(voices_huggingface, "_extract_bundle", lambda *_: (tmp_path, []))

        resp = getattr(client, method)(url, **kwargs)

        assert resp.status_code >= 400
        assert FAKE_TOKEN not in resp.text
        assert FAKE_TOKEN not in caplog.text
