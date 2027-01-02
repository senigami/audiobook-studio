"""Voice bridge for Studio 2.0.

This is the only place that should route a voice request to a concrete engine
implementation.
"""

from __future__ import annotations

import json
import logging
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from app.engines.engine_ids import is_built_in
from app.engines.registry import load_engine_registry
from app.engines.bridge_remote import RemoteBridgeHandler


logger = logging.getLogger(__name__)

# Engines whose plugin is being replaced right now. Shared by every bridge instance.
_engines_being_updated: set[str] = set()
_engines_being_updated_lock = threading.Lock()


class VoiceBridge:
    """Routes voice requests to the correct engine adapter or TTS Server.

    The Studio 2.0 runtime always routes through the TTS Server over HTTP.
    """

    def __init__(self, *, registry_loader, tts_client_factory=None):
        self._registry_loader = registry_loader
        self.remote = RemoteBridgeHandler(tts_client_factory=tts_client_factory)

    def synthesize(self, request: dict[str, Any]) -> dict[str, Any]:
        """Route synthesis request."""
        return self.remote.synthesize(request)

    def cancel(self, task_id: str) -> bool:
        """Signal the remote bridge to cancel a specific task."""
        return self.remote.cancel(task_id)

    def _forget_registry(self) -> None:
        """Drop the cached registry after a change to an engine's state.

        Enqueue reads enablement from the registry; a copy cached before the
        change would refuse a just-enabled engine for the cache TTL (#508).
        """
        cache_clear = getattr(self._registry_loader, "cache_clear", None)
        if callable(cache_clear):
            cache_clear()

    @contextmanager
    def hold_for_update(self, engine_id: str):
        """Make the engine unavailable to new work while its plugin is replaced.

        The caller checks for running work after entering: work that started
        earlier is seen by that check, and work that would start later is
        refused by ``is_engine_enabled``, so none can begin during the update.
        """
        with _engines_being_updated_lock:
            _engines_being_updated.add(engine_id)
        try:
            yield
        finally:
            with _engines_being_updated_lock:
                _engines_being_updated.discard(engine_id)

    def is_engine_updating(self, engine_id: str) -> bool:
        with _engines_being_updated_lock:
            return engine_id in _engines_being_updated

    def is_engine_enabled(self, engine_id: str) -> bool:
        """Check whether an engine is enabled in settings and not being updated."""
        if self.is_engine_updating(engine_id):
            return False
        registry = self._registry_loader()
        registration = registry.get(engine_id)
        if not registration:
            return False

        from app.db.state import get_settings
        settings = get_settings()
        enabled_plugins = settings.get("enabled_plugins") or {}
        default_enabled = is_built_in(engine_id) or registration.manifest.verified
        return bool(enabled_plugins.get(engine_id, default_enabled))

    def get_synthesis_plan(self, request: dict[str, Any]) -> Any:
        """Query an engine for its preferred synthesis plan."""
        return self.remote.get_synthesis_plan(request)

    def verify_engine(self, engine_id: str, timeout: float | None = None) -> dict[str, Any]:
        """Trigger remote engine verification."""
        try:
            if timeout is None:
                return self.remote.verify_engine(engine_id)
            return self.remote.verify_engine(engine_id, timeout=timeout)
        finally:
            self._forget_registry()

    def run_test(self, engine_id: str) -> dict[str, Any]:
        """Trigger remote engine self-contained test (the TTS Server verifies)."""
        try:
            return self.remote.run_test(engine_id)
        finally:
            self._forget_registry()

    def check_readiness(
        self, engine_id: str, profile_id: str, settings: dict[str, Any], profile_dir: str | None
    ) -> tuple[bool, str]:
        """Check if a voice profile is ready."""
        return True, "Assumed ready (TTS Server)"

    def describe_registry(self) -> list[dict[str, Any]]:
        """Return discovery metadata for all registered engines."""
        from .errors import EngineUnavailableError
        try:
            results = self.remote.describe_registry()
        except EngineUnavailableError as exc:
            # Fall back to local registry via our loader
            registry = self._registry_loader()
            results = [reg.to_dict() for reg in registry.values()]
            for data in results:
                # Mark as unavailable because the remote bridge (synthesis path) is down
                data["health"]["available"] = False
                data["health"]["ready"] = False
                data["health"]["status"] = "unavailable"
                data["health"]["message"] = f"TTS Server unavailable: {exc}"
                # Sync top-level status/message for UI compatibility
                data["status"] = "unavailable"
                data["health_message"] = data["health"]["message"]
                data["setup_message"] = data["health"]["message"]

        # Enrich with the latest self-test result kept in plugin data.
        from app.engines.test_metadata import last_test_path  # noqa: PLC0415
        for data in results:
            engine_id = data.get("engine_id")
            try:
                meta_path = last_test_path(engine_id)
            except ValueError:
                continue
            if meta_path.exists():
                try:
                    data["last_test"] = json.loads(meta_path.read_text(encoding="utf-8"))
                except Exception:
                    pass

        # Enrich with operational speed calibration metrics
        try:
            from app.tts_server.performance_settings import (  # noqa: PLC0415
                computer_speed_multiplier_from_cps,
                resolve_engine_settings_model,
                engine_model_render_history,
            )
            from app.orchestration.scheduler.eta import (  # noqa: PLC0415
                get_calibrated_model_params,
                get_calibration_confidence,
            )

            for data in results:
                engine_id = data.get("engine_id")
                if not engine_id:
                    continue
                try:
                    tts_model = resolve_engine_settings_model(engine_id)
                    history = engine_model_render_history(engine_id, tts_model)
                    params = get_calibrated_model_params(history)
                    confidence = get_calibration_confidence(history)
                    current_settings = data.get("current_settings")
                    if not isinstance(current_settings, dict):
                        current_settings = {}
                        data["current_settings"] = current_settings
                    data["calibration_sample_count"] = len(history)
                    data["calibration_since"] = history[0].get("completed_at") if history else None
                    data["calibration_confidence_percent"] = confidence
                    if params:
                        calibrated_cps, _ = params
                        data["calibrated_cps"] = round(calibrated_cps, 2)
                        current_settings["computer_speed_multiplier"] = computer_speed_multiplier_from_cps(calibrated_cps)
                    else:
                        data["calibrated_cps"] = None
                        current_settings["computer_speed_multiplier"] = None
                except Exception:
                    data["calibrated_cps"] = None
                    data["calibration_confidence_percent"] = None
                    data["calibration_sample_count"] = 0
                    data["calibration_since"] = None
                    current_settings = data.get("current_settings")
                    if isinstance(current_settings, dict):
                        current_settings["computer_speed_multiplier"] = None
        except Exception:
            pass

        return results

    def update_engine_settings(self, engine_id: str, settings: dict[str, Any]) -> dict[str, Any]:
        """Update and persist settings for an engine."""
        try:
            return self.remote.update_settings(engine_id, settings)
        finally:
            self._forget_registry()

    def clear_engine_setting(self, engine_id: str, setting_key: str) -> dict[str, Any]:
        """Clear a read-only computed setting for an engine."""
        try:
            return self.remote.clear_setting(engine_id, setting_key)
        finally:
            self._forget_registry()

    def refresh_plugins(self) -> dict[str, Any]:
        """Re-scan for new plugins."""
        return self.remote.refresh_plugins()

    def preview(
        self,
        engine_id_or_request: str | dict[str, Any],
        request: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Route preview request.

        Most callers pass a complete request payload containing ``engine_id``.
        The Settings engine test endpoint passes ``engine_id`` separately; this
        method normalizes both call shapes before routing.
        """
        if request is None:
            payload = dict(engine_id_or_request)
        else:
            payload = dict(request)
            payload.setdefault("engine_id", str(engine_id_or_request))

        return self.remote.preview(payload)

    def install_dependencies(self, engine_id: str) -> dict[str, Any]:
        """Trigger dependency installation."""
        return self.remote.install_dependencies(engine_id)

    def remove_plugin(self, engine_id: str, delete_data: bool = False) -> dict[str, Any]:
        """Uninstall a plugin."""
        try:
            return self.remote.delete_engine(engine_id, delete_data=delete_data)
        finally:
            self._forget_registry()

    def engine_data_size(self, engine_id: str) -> dict[str, Any]:
        """Return deletable data size in bytes for an engine."""
        return self.remote.engine_data_size(engine_id)

    def import_plugin(self, file_content: bytes, filename: str) -> dict[str, Any]:
        """Import a plugin from a zip file."""
        return self.remote.import_plugin(file_content, filename)

    def preview_plugin(self, file_content: bytes, filename: str) -> dict[str, Any]:
        """Stage plugin zip and return manifest metadata without installing."""
        return self.remote.preview_plugin(file_content, filename)

    def preview_github_plugin(self, git_url: str, commit: str | None = None) -> dict[str, Any]:
        """Stage a GitHub plugin repo and return manifest metadata without installing."""
        if commit is None:
            return self.remote.preview_github_plugin(git_url)
        return self.remote.preview_github_plugin(git_url, commit=commit)

    def update_plugin(self, engine_id: str, git_url: str, commit: str, version: str) -> dict[str, Any]:
        """Replace an installed plugin with the pinned commit of a newer reviewed version."""
        try:
            return self.remote.update_plugin(engine_id, git_url, commit, version)
        finally:
            self._forget_registry()

    def confirm_plugin_import(self, token: str) -> dict[str, Any]:
        """Complete a staged plugin import."""
        return self.remote.confirm_plugin_import(token)

    def cancel_plugin_staging(self, token: str) -> dict[str, Any]:
        """Discard a staged plugin import."""
        return self.remote.cancel_plugin_staging(token)

    def get_engine_requirements(self, engine_id: str) -> dict[str, Any]:
        """Return requirements.txt lines for an installed engine."""
        return self.remote.get_engine_requirements(engine_id)

    def list_engine_voices(self, engine_id: str) -> dict[str, Any]:
        """Return the voices an engine offers (engines declaring ``stock_voices``)."""
        return self.remote.list_engine_voices(engine_id)

    def engine_account_usage(self, engine_id: str) -> dict[str, Any]:
        """Return an engine's account usage (engines declaring ``account_usage``)."""
        return self.remote.engine_account_usage(engine_id)

    def get_logs(self, engine_id: str) -> dict[str, Any]:
        """Fetch recent logs for an engine."""
        from .watchdog import get_watchdog # noqa: PLC0415
        watchdog = get_watchdog()

        logs = ""
        if watchdog:
            logs = watchdog.get_logs()

        if not logs:
            from app.core.config import LOG_DIR # noqa: PLC0415
            log_dir = LOG_DIR

            msg = "Direct log streaming is not available in the UI."
            if log_dir.exists():
                msg += f" Please check the '{log_dir}' directory for detailed engine and server output."
            else:
                msg += f" No log directory was found at '{log_dir}'."

            return {
                "ok": False,
                "logs": msg,
                "message": msg,
                "engine_id": engine_id,
            }

        return {
            "ok": True,
            "logs": logs,
            "message": "Logs retrieved from TTS Server buffer.",
            "engine_id": engine_id,
        }

def create_voice_bridge() -> VoiceBridge:
    """Create the voice bridge with registry dependency wiring."""
    return VoiceBridge(registry_loader=load_engine_registry)
