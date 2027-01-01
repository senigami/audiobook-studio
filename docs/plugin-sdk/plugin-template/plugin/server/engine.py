"""Reference plugin engine for Studio TTS plugin authors.

This file is intentionally small and readable. Copy it into a real plugin
folder, then replace the placeholder synthesis logic with your engine code.
"""

from __future__ import annotations

import math
import wave
import json
from pathlib import Path
from typing import Any

from studio_plugin_sdk import (
    StudioTTSEngine,
    SynthesisPlan,
    TTSRequest,
    TTSResult,
    VerificationResult,
    VoiceProcessingHooks,
)


class ExampleProcessingHooks(VoiceProcessingHooks):
    """Optional hook implementation used by the template engine."""

    def plan_synthesis(self, req: TTSRequest) -> SynthesisPlan:
        settings = req.settings or {}
        return SynthesisPlan(
            chunk_size=int(settings.get("chunk_size", 220)),
            speed_factor=float(settings.get("speed_factor", 1.0)),
            emotion=str(settings.get("emotion") or "") or None,
            metadata={"template": True},
        )

    def preprocess_request(self, request: dict[str, Any]) -> None:
        request.setdefault("speed", 1.0)
        request.setdefault("voice_id", request.get("settings", {}).get("voice_id", "default"))

    def select_voice(self, profile_id: str, settings: dict[str, Any]) -> str | None:
        return settings.get("voice_id") or None

    def postprocess_audio(self, output_path: str, settings: dict[str, Any]) -> None:
        # Template hook: no-op. Real plugins can normalize, tag, or clean up audio here.
        return None

    def check_readiness(self, profile_id: str, settings: dict[str, Any], profile_dir: str | None) -> tuple[bool, str]:
        """Check if a voice profile is ready for synthesis.

        Template implementation requires at least one .wav file in the profile.
        """
        import os
        if profile_dir and os.path.isdir(profile_dir):
            wavs = [f for f in os.listdir(profile_dir) if f.lower().endswith(".wav") and f != "sample.wav"]
            if wavs:
                return True, "OK"
        return False, "Add at least one sample before using this voice."


class CloudMockEngine(StudioTTSEngine):
    """Concrete proof-of-concept engine that mocks a cloud synthesis API.

    This engine demonstrates how a third-party plugin can use hooks for request
    shaping, settings validation, and environment checks while keeping the
    main synthesis loop small and isolated.
    """

    def hooks(self) -> VoiceProcessingHooks:
        return ExampleProcessingHooks()

    def info(self) -> dict[str, Any]:
        return {
            "engine_family": "mock",
            "runtime": "cloud-poc",
            "supports_preview": True,
            "api_endpoint": "https://api.mock-tts.example/v1",
        }

    def check_env(self) -> tuple[bool, str]:
        # PoC: In a real cloud plugin, check for API keys here.
        return True, "OK"

    def check_request(self, req: TTSRequest) -> tuple[bool, str]:
        if not req.text.strip():
            return False, "Text is required"
        if not req.output_path:
            return False, "Output path is required"
        return True, "OK"

    def synthesize(self, req: TTSRequest) -> TTSResult:
        """Mock cloud synthesis by writing silence."""
        output_path = Path(req.output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)

        settings = req.settings or {}
        sample_rate = int(settings.get("sample_rate", 22050))
        speed_factor = float(settings.get("speed_factor", 1.0))

        # Calculate mock duration based on text length.
        seconds = max(0.5, min(5.0, len(req.text) / 50.0))
        if speed_factor > 0:
            seconds /= speed_factor
        frame_count = max(1, math.floor(sample_rate * seconds))

        # Write a valid (but silent) WAV file.
        with wave.open(str(output_path), "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(sample_rate)
            wav_file.writeframes(b"\x00\x00" * frame_count)

        return TTSResult(
            ok=True,
            output_path=str(output_path),
            duration_sec=seconds,
            warnings=["Cloud-Mock: No real network request was made (PoC Mode)."],
        )

    def run_test(self, settings: dict[str, Any] | None = None) -> VerificationResult:
        """Render one short line. Verify and Run Test both call this.

        An engine can't be turned on until this passes. Studio plays the result
        from ``self.test_output_path()`` (in plugin data, never the plugin
        folder), so write it there. An engine that needs
        a reference voice can ship one in ``assets/`` and call
        ``super().run_test(asset_search_order=["voice.wav"], settings=settings)``.
        """
        ok, message = self.check_env()
        if not ok:
            return VerificationResult(ok=False, message=message)

        plugin_dir = Path(__file__).parents[2]
        manifest = json.loads((plugin_dir / "manifest.json").read_text(encoding="utf-8"))
        result = self.synthesize(
            TTSRequest(
                text=manifest.get("test_text") or "This is a verification test.",
                output_path=str(self.test_output_path()),
                settings=settings or {},
            )
        )
        if not result.ok:
            return VerificationResult(ok=False, message=result.error or "Synthesis failed")
        return VerificationResult(ok=True, message="Test passed")

    def settings_schema(self) -> dict[str, Any]:
        schema_path = Path(__file__).parents[2] / "settings_schema.json"
        try:
            return json.loads(schema_path.read_text(encoding="utf-8"))
        except Exception:
            return {"type": "object", "properties": {}}

    def preview(self, req: TTSRequest) -> TTSResult:
        return self.synthesize(req)

    def shutdown(self) -> None:
        return None
