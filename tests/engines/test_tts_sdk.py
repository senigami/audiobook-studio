"""Tests for the TTS SDK contract types (TTSRequest, TTSResult)."""

from __future__ import annotations

import pytest

from app.engines.voice.sdk import TTSRequest


class TestTtsRequest:

    def test_is_frozen(self):
        req = TTSRequest(text="Test", output_path="/tmp/out.wav")
        with pytest.raises((AttributeError, TypeError)):
            req.text = "modified"  # type: ignore[misc]
