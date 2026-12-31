"""Priority mode comes from the api_priority_mode setting alone (#519)."""

from __future__ import annotations

from unittest.mock import patch

from app.orchestration.scheduler import policies


def test_the_setting_decides_the_mode():
    with patch("app.db.state.get_settings", return_value={"api_priority_mode": "api_first"}):
        assert policies.get_priority_mode() == policies.API_FIRST


def test_an_unreadable_store_falls_back_to_studio_first_and_ignores_the_env(monkeypatch):
    # The settings store always seeds api_priority_mode, so the old
    # TTS_API_PRIORITY env fallback could only run when the store failed.
    # It is gone: the env var must not change the order any more.
    monkeypatch.setenv("TTS_API_PRIORITY", "api_first")
    with patch("app.db.state.get_settings", side_effect=RuntimeError("store unreadable")):
        assert policies.get_priority_mode() == policies.STUDIO_FIRST


def test_an_unknown_stored_mode_falls_back_to_studio_first(monkeypatch):
    monkeypatch.setenv("TTS_API_PRIORITY", "api_first")
    with patch("app.db.state.get_settings", return_value={"api_priority_mode": "bogus"}):
        assert policies.get_priority_mode() == policies.STUDIO_FIRST
