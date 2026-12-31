"""Engine-not-ready messages must send the user to the Engines page, not Settings."""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest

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


def _unlisted_disabled():
    bridge = MagicMock()
    bridge.describe_registry.return_value = []
    bridge.is_engine_enabled.return_value = False
    with patch("app.api.routers.generation_shared.create_voice_bridge", return_value=bridge):
        response = generation_shared._ensure_engines_enabled(["xtts"])
    return json.loads(response.body)["message"]


@pytest.mark.parametrize(
    "message_for",
    [
        lambda: _validate({"engine_id": "xtts", "display_name": "XTTS", "enabled": False}, enabled=False),
        lambda: _validate({"engine_id": "xtts", "display_name": "XTTS", "enabled": True, "status": "needs_setup"}),
        lambda: _validate({"engine_id": "xtts", "display_name": "XTTS", "enabled": False, "can_enable": False}),
        _unlisted_disabled,
    ],
    ids=["disabled", "needs_setup", "cannot_enable_fallback", "unlisted_disabled"],
)
def test_engine_not_ready_message_points_to_engines_page(message_for):
    message = message_for()
    assert "Engines page" in message
    assert "Settings" not in message
