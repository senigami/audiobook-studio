"""XTTS request defaults (speed, safe_mode) are resolved once, Studio-side.

The Studio handlers read the voice profile's speed and put it on the request;
the bridge forwards it as a synthesis setting and the XTTS server engine reads
it. The adapter's hooks add nothing on top, so the defaults run exactly once.
"""

from __future__ import annotations

from unittest.mock import MagicMock

from app.engines.bridge import VoiceBridge
from studio_plugin_sdk import VoiceProcessingHooks


def test_voice_profile_speed_reaches_the_synthesis_request():
    client = MagicMock()
    client.synthesize.return_value = {"ok": True, "output_path": "/tmp/o.wav", "duration_sec": 1.0}
    bridge = VoiceBridge(registry_loader=lambda: {}, tts_client_factory=lambda: client)

    bridge.synthesize({
        "engine_id": "xtts",
        "script_text": "Hello",
        "output_path": "/tmp/o.wav",
        "voice_profile_id": "narrator",
        "speed": 1.35,
        "safe_mode": False,
    })

    settings = client.synthesize.call_args.kwargs["settings"]
    assert settings["speed"] == 1.35
    assert settings["safe_mode"] is False


def test_xtts_hooks_do_not_re_apply_request_defaults():
    from tts_engines.tts_xtts.plugin.studio.app_adapter import XttsProcessingHooks

    assert XttsProcessingHooks.preprocess_request is VoiceProcessingHooks.preprocess_request
    request = {"speed": 1.35}
    XttsProcessingHooks().preprocess_request(request)
    assert request == {"speed": 1.35}
