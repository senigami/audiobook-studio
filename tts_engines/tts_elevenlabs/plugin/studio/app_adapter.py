"""ElevenLabs adapter for the Studio host's engine registry.

Satisfies ``studio_plugin_sdk.VoiceEngineAdapter`` structurally and subclasses
nothing host-side, so it has no ``app.*`` import at any scope. Synthesis and
preview are owned by VoiceBridge and the TTS Server, so they are not
implemented here (the host's own registry proxy does the same).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from studio_plugin_sdk import (
    EngineHealthModel,
    EngineManifestModel,
    EngineRequestError,
    VoiceProcessingHooks,
)
from studio_plugin_sdk.engine_adapter import normalize_output_format
from studio_plugin_sdk.plugin_utils import load_settings_schema


class ElevenLabsVoiceEngine:
    """Studio-side description of the ElevenLabs engine."""

    def __init__(self, *, manifest: EngineManifestModel):
        self.manifest = manifest

    def hooks(self) -> VoiceProcessingHooks:
        return VoiceProcessingHooks()

    def describe_health(self) -> EngineHealthModel:
        """Readiness lives in the TTS Server (it holds the API key); the adapter reports only that it loaded."""
        return EngineHealthModel(
            engine_id=self.manifest.engine_id,
            available=True,
            ready=False,
            status="needs_setup",
            message="ElevenLabs readiness is reported by the TTS Server.",
        )

    def settings_schema(self) -> dict[str, Any]:
        schema = load_settings_schema(Path(__file__).parents[2] / "settings_schema.json", engine_name="ElevenLabs")
        return dict(schema) if isinstance(schema, dict) else {}

    def current_settings(self) -> dict[str, Any]:
        """Empty by design: settings are owned by the TTS Server's settings store."""
        return {}

    def validate_environment(self) -> None:
        raise NotImplementedError("ElevenLabs readiness is reported by the TTS Server, not validate_environment().")

    def build_voice_asset(self, request: dict[str, object]) -> dict[str, object]:
        raise NotImplementedError("ElevenLabs voices are chosen from the account's voice list, not built.")

    def validate_request(self, request: dict[str, object]) -> None:
        if not isinstance(request, dict):
            raise EngineRequestError("ElevenLabs requests must be provided as a mapping.")
        engine_id = str(request.get("engine_id") or "").strip()
        if engine_id and engine_id != self.manifest.engine_id:
            raise EngineRequestError("ElevenLabs request is targeting a different engine.")
        if not str(request.get("voice_profile_id") or "").strip():
            raise EngineRequestError("ElevenLabs requests must include voice_profile_id.")
        if not str(request.get("script_text") or "").strip():
            raise EngineRequestError("ElevenLabs requests must include script_text.")
        normalize_output_format(request, engine_name="ElevenLabs", allow_mp3=bool(request.get("output_path")))

    def synthesize(self, request: dict[str, object]) -> dict[str, object]:
        raise NotImplementedError("Synthesis must route through VoiceBridge, not the engine adapter.")

    def preview(self, request: dict[str, object]) -> dict[str, object]:
        raise NotImplementedError("Preview must route through VoiceBridge, not the engine adapter.")
