"""Engine-not-ready messages must send the user to the Engines page, not Settings."""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

from app.api.routers import generation_shared


def _bridge(entry, enabled=True):
    bridge = MagicMock()
    bridge.describe_registry.return_value = [entry]
    bridge.is_engine_enabled.return_value = enabled
    return bridge


def _validate(entry, enabled=True):
    with patch("app.api.routers.generation_shared.get_settings", return_value={"default_engine": "xtts"}), \
         patch("app.engines.voice_engines.resolve_profile_engine", return_value="xtts"), \
         patch("app.engines.bridge.create_voice_bridge", return_value=_bridge(entry, enabled)):
        response = generation_shared._validate_generation_engines("c1", "Voice1", [])
    assert response is not None
    assert response.status_code == 400
    return json.loads(response.body)["message"]


def test_disabled_engine_message_points_to_engines_page():
    message = _validate({"engine_id": "xtts", "display_name": "XTTS", "enabled": False}, enabled=False)
    assert "Engines page" in message
    assert "Settings" not in message


def test_needs_setup_engine_message_points_to_engines_page():
    message = _validate(
        {"engine_id": "xtts", "display_name": "XTTS", "enabled": True, "status": "needs_setup"}
    )
    assert "Engines page" in message
    assert "Settings" not in message


def test_cannot_enable_fallback_message_points_to_engines_page():
    message = _validate({"engine_id": "xtts", "display_name": "XTTS", "enabled": False, "can_enable": False})
    assert "Engines page" in message
    assert "Settings" not in message


def test_unlisted_disabled_engine_message_points_to_engines_page():
    bridge = MagicMock()
    bridge.describe_registry.return_value = []
    bridge.is_engine_enabled.return_value = False
    with patch("app.api.routers.generation_shared.create_voice_bridge", return_value=bridge):
        response = generation_shared._ensure_engines_enabled(["xtts"])
    message = json.loads(response.body)["message"]
    assert "Engines page" in message
    assert "Settings" not in message
