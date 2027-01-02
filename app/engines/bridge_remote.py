"""TTS Server (remote) voice bridge handler."""

from __future__ import annotations
import logging
from typing import Any, Callable

from app.engines.errors import EngineOutputRejectedError, EngineUnavailableError
from app.engines.bridge_utils import (
    extract_engine_id,
    extract_synthesis_settings,
    infer_audio_format,
)

logger = logging.getLogger(__name__)


class RemoteBridgeHandler:
    """Handles voice requests via TTS Server HTTP client."""

    def __init__(self, tts_client_factory: Callable[[], Any] | None = None):
        self._tts_client_factory = tts_client_factory

    def synthesize(self, request: dict[str, Any]) -> dict[str, Any]:
        """Route synthesis to TTS Server."""
        from app.engines.tts_client import TtsServerError, TtsServerOutputRejectedError
        engine_id = extract_engine_id(request)
        client = self._get_tts_client()

        try:
            result = client.synthesize(
                engine_id=engine_id,
                text=str(request.get("script_text", "")),
                output_path=str(request.get("output_path", "")),
                voice_ref=request.get("reference_audio_path") or None,
                settings=extract_synthesis_settings(request),
                language=str(request.get("language", "en")),
                script=request.get("script"),
                task_id=request.get("task_id"),
            )
        except TtsServerOutputRejectedError as exc:
            raise EngineOutputRejectedError(exc.reason) from exc
        except TtsServerError as exc:
            raise EngineUnavailableError(f"TTS Server synthesis failed: {exc}") from exc

        return {
            "status": "ok",
            "bridge": "tts-server-bridge",
            "engine_id": engine_id,
            "ephemeral": False,
            "audio_path": result.get("output_path"),
            "audio_format": infer_audio_format(str(request.get("output_path", ""))),
            "request_fingerprint": request.get("request_fingerprint"),
            "synthesis_request": {
                "engine_id": engine_id,
                "script_text": request.get("script_text"),
                "output_path": request.get("output_path"),
            },
            "tts_server_result": result,
        }

    def cancel(self, task_id: str) -> bool:
        """Forward cancellation to TTS Server."""
        try:
            client = self._get_tts_client()
            return client.cancel(task_id)
        except Exception as exc:
            logger.warning("Failed to forward cancel(%s) to TTS Server: %s", task_id, exc)
            return False

    def preview(self, request: dict[str, Any]) -> dict[str, Any]:
        """Route preview to TTS Server."""
        from app.engines.tts_client import TtsServerError
        engine_id = extract_engine_id(request)
        client = self._get_tts_client()

        try:
            result = client.preview(
                engine_id=engine_id,
                text=str(request.get("script_text", "")),
                output_path=str(request.get("output_path", "")),
                voice_ref=request.get("reference_audio_path") or None,
                settings=extract_synthesis_settings(request),
                language=str(request.get("language", "en")),
                task_id=request.get("task_id"),
            )
        except TtsServerError as exc:
            raise EngineUnavailableError(f"TTS Server preview failed: {exc}") from exc

        return {
            "status": "ok",
            "bridge": "tts-server-preview-bridge",
            "engine_id": engine_id,
            "ephemeral": True,
            "audio_path": result.get("output_path"),
            "audio_format": "wav",
            "tts_server_result": result,
        }

    def get_synthesis_plan(self, request: dict[str, Any]) -> Any:
        """Fetch synthesis plan from TTS Server."""
        if request.get("engine_id") == "unknown":
            # The line's voice names no engine yet, so there is nothing to ask.
            from app.engines.voice.sdk import SynthesisPlan
            return SynthesisPlan()
        try:
            client = self._get_tts_client()
            engine_id = extract_engine_id(request)
            payload = client.plan_synthesis(
                engine_id=engine_id,
                text=str(request.get("script_text", "")),
                output_path=str(request.get("output_path", "")),
                voice_ref=request.get("reference_audio_path") or None,
                settings=extract_synthesis_settings(request),
                language=str(request.get("language", "en")),
                script=request.get("script"),
                task_id=request.get("task_id"),
            )
            from app.engines.voice.sdk import SynthesisPlan
            return SynthesisPlan(**payload)
        except Exception as exc:
            logger.warning("Failed to fetch synthesis plan from TTS Server: %s", exc)
            from app.engines.voice.sdk import SynthesisPlan
            return SynthesisPlan()

    def describe_registry(self) -> list[dict[str, Any]]:
        """Fetch engine list from TTS Server."""
        from app.engines.tts_client import TtsServerError

        try:
            client = self._get_tts_client()
            return client.get_engines()
        except EngineUnavailableError as exc:
            # Re-raise so the API layer can decide how to handle it (e.g. 503)
            raise exc
        except TtsServerError as exc:
            raise EngineUnavailableError(f"Could not retrieve engine list from TTS Server: {exc}") from exc

    def update_settings(self, engine_id: str, settings: dict[str, Any]) -> dict[str, Any]:
        """Update settings via TTS Server."""
        return self._get_tts_client().update_settings(engine_id, settings)

    def clear_setting(self, engine_id: str, setting_key: str) -> dict[str, Any]:
        """Clear a read-only computed setting via TTS Server."""
        return self._get_tts_client().clear_setting(engine_id, setting_key)

    def refresh_plugins(self) -> dict[str, Any]:
        """Refresh plugins via TTS Server."""
        return self._get_tts_client().refresh_plugins()

    def verify_engine(self, engine_id: str, timeout: float | None = None) -> dict[str, Any]:
        """Verify engine via TTS Server."""
        return self._get_tts_client().verify_engine(engine_id, timeout=timeout)

    def run_test(self, engine_id: str) -> dict[str, Any]:
        """Run self-contained test via TTS Server."""
        return self._get_tts_client().run_test(engine_id)

    def install_dependencies(self, engine_id: str) -> dict[str, Any]:
        """Install dependencies via TTS Server."""
        return self._get_tts_client().install_dependencies(engine_id)

    def delete_engine(self, engine_id: str, delete_data: bool = False) -> dict[str, Any]:
        """Delete/Uninstall engine via TTS Server."""
        return self._get_tts_client().delete_engine(engine_id, delete_data=delete_data)

    def engine_data_size(self, engine_id: str) -> dict[str, Any]:
        """Return deletable data size in bytes via TTS Server."""
        return self._get_tts_client().engine_data_size(engine_id)

    def import_plugin(self, file_content: bytes, filename: str) -> dict[str, Any]:
        """Import plugin zip via TTS Server."""
        return self._get_tts_client().import_plugin(file_content, filename)

    def preview_plugin(self, file_content: bytes, filename: str) -> dict[str, Any]:
        """Stage plugin zip and return manifest metadata without installing."""
        return self._get_tts_client().preview_plugin(file_content, filename)

    def preview_github_plugin(self, git_url: str, commit: str | None = None) -> dict[str, Any]:
        """Stage a GitHub plugin repo and return manifest metadata without installing."""
        if commit is None:
            return self._get_tts_client().preview_github_plugin(git_url)
        return self._get_tts_client().preview_github_plugin(git_url, commit=commit)

    def update_plugin(self, engine_id: str, git_url: str, commit: str, version: str) -> dict[str, Any]:
        """Replace an installed plugin with a pinned commit via TTS Server."""
        return self._get_tts_client().update_plugin(engine_id, git_url, commit, version)

    def confirm_plugin_import(self, token: str) -> dict[str, Any]:
        """Complete a staged plugin import."""
        return self._get_tts_client().confirm_plugin_import(token)

    def cancel_plugin_staging(self, token: str) -> dict[str, Any]:
        """Discard a staged plugin import."""
        return self._get_tts_client().cancel_plugin_staging(token)

    def get_engine_requirements(self, engine_id: str) -> dict[str, Any]:
        """Return requirements.txt lines for an installed engine."""
        return self._get_tts_client().get_engine_requirements(engine_id)

    def list_engine_voices(self, engine_id: str) -> dict[str, Any]:
        """Return the engine's own voices via the TTS Server."""
        return self._get_tts_client().get_engine_voices(engine_id)

    def engine_account_usage(self, engine_id: str) -> dict[str, Any]:
        """Return the engine's account usage via the TTS Server."""
        return self._get_tts_client().get_engine_usage(engine_id)

    def _get_tts_client(self) -> Any:
        """Connect to global watchdog client."""
        if self._tts_client_factory is not None:
            return self._tts_client_factory()
        from app.engines.watchdog import _global_watchdog
        if _global_watchdog is None:
            raise EngineUnavailableError("TTS Server is starting up... please wait a few seconds and try again.")

        if not _global_watchdog.is_healthy():
            if _global_watchdog.is_circuit_open():
                raise EngineUnavailableError("TTS Server circuit breaker is OPEN. Synthesis unavailable.")
            raise EngineUnavailableError("TTS Server is currently unhealthy or restarting.")

        return _global_watchdog.get_client()
