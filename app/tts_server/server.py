"""TTS Server FastAPI application.

This module is the HTTP boundary for the TTS Server subprocess.  It is the
only place that should import FastAPI, uvicorn, or HTTP-related machinery.

Callers from Studio should go through the VoiceBridge HTTP client
(``app.engines.bridge``) not import this module directly.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
import logging
import os
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, File, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from app.core.config import PLUGINS_DIR
from app.core.request_origin import cross_site_write, host_allowed
from app.tts_server.performance_settings import (
    COMPUTER_SPEED_MULTIPLIER_KEY,
    clear_engine_computer_speed_baseline,
)
from app.tts_server.health import (
    build_engine_detail,
    build_health_response,
    call_check_env,
    engine_status,
)
from app.engines.enablement import can_enable_engine
from app.engines.tts_auth import TOKEN_HEADER
from app.engines.engine_ids import PLUGIN_FOLDER_RE, is_built_in
from app.tts_server.plugin_loader import LoadedPlugin, discover_plugins
from app.tts_server.settings_store import (
    load_settings,
    merge_settings,
    save_settings,
    redact_secret_settings,
    _load_settings_schema,
)
from app.tts_server.verification import verify_plugin
from app.tts_server.stock_voices import StockVoicesNotOffered, list_stock_voices
from app.tts_server.vendor_errors import log_vendor_failure
from app.tts_server import account_usage, plugin_staging

logger = logging.getLogger(__name__)

# Fixed client-facing messages, keyed by failure category. Nothing derived from
# an exception or engine error text may reach a response body (security.md,
# Status Payload Rule); the full detail goes to the server log under the same
# correlation id.
_SYNTHESIS_ERROR_MESSAGES = {
    "engine_unavailable": "The voice engine is unavailable.",
    "invalid_request": "The synthesis request was not valid for this engine.",
    "timeout": "Synthesis timed out.",
    "synthesis_failed": "Synthesis failed.",
    "quota_exceeded": (
        "This engine's allowance for this period is used up. "
        "Wait for it to reset or upgrade your plan with the engine's service."
    ),
}


_VALIDATION_ERROR_MESSAGES = {
    "request_validation_failed": "The synthesis request failed validation.",
    "voice_sample_missing": "The voice sample for this request could not be found.",
}


def _classify_synthesis_exception(exc: BaseException) -> str:
    """Pick a failure category from the exception TYPE only, never its message."""
    from studio_plugin_sdk.errors import AllowanceExhaustedError  # noqa: PLC0415

    if isinstance(exc, AllowanceExhaustedError):
        return "quota_exceeded"
    if isinstance(exc, TimeoutError):
        return "timeout"
    if isinstance(exc, (ImportError, FileNotFoundError, ConnectionError)):
        return "engine_unavailable"
    if isinstance(exc, (ValueError, TypeError, KeyError)):
        return "invalid_request"
    return "synthesis_failed"


def _synthesis_failure(code: str, correlation_id: str) -> HTTPException:
    return HTTPException(
        status_code=500,
        detail={
            "code": code,
            "message": _SYNTHESIS_ERROR_MESSAGES[code],
            "correlation_id": correlation_id,
        },
    )


def _validation_failure(engine_id: str, req: Any, message: str) -> HTTPException:
    """Build the coded 422 for a failed ``check_request``; the engine's text is only logged."""
    correlation_id = uuid.uuid4().hex[:12]
    voice_ref = getattr(req, "voice_ref", None)
    sample_missing = bool(voice_ref) and not Path(str(voice_ref)).is_file()
    code = "voice_sample_missing" if sample_missing else "request_validation_failed"
    logger.error(
        "Request validation failed for engine %s [correlation_id=%s]: %s",
        engine_id,
        correlation_id,
        message,
    )
    return HTTPException(
        status_code=422,
        detail={
            "code": code,
            "message": _VALIDATION_ERROR_MESSAGES[code],
            "correlation_id": correlation_id,
        },
    )


# ---------------------------------------------------------------------------
# Application state
# ---------------------------------------------------------------------------

@asynccontextmanager
async def _lifespan(_app: FastAPI):
    """Announce readiness once the ASGI app has fully started."""
    _announce_ready()
    yield


app = FastAPI(
    lifespan=_lifespan,
    title="Studio TTS Server",
    description="Local speech synthesis API for Audiobook Studio.",
    version="2.0.1",
)


# Set by the entry point before the server listens; empty refuses everyone.
_auth_token = ""


def set_auth_token(token: str) -> None:
    global _auth_token
    _auth_token = token


@app.middleware("http")
async def request_origin_middleware(request: Request, call_next):
    """Refuse cross-site writes, unexpected Host headers and callers without the token.

    Studio's own client sends no Origin, a loopback Host and the start-up token.
    No route is open, health included: nothing outside Studio reads it (#808).
    """
    host_header = request.headers.get("host", "")
    if not host_allowed(host_header) and not (
        host_header.split(":")[0] == "testserver" and os.environ.get("APP_TEST_MODE") == "1"
    ):
        return JSONResponse(status_code=400, content={"detail": "Unrecognized Host header."})
    if cross_site_write(
        request.method,
        request.headers.get("origin"),
        request.headers.get("sec-fetch-site", ""),
        host_header,
    ):
        return JSONResponse(status_code=403, content={"detail": "Cross-site request refused."})
    sent = request.headers.get(TOKEN_HEADER, "").encode("utf-8")
    if not _auth_token or not hmac.compare_digest(sent, _auth_token.encode("utf-8")):
        return JSONResponse(status_code=401, content={"detail": "This voice server only answers Audiobook Studio."})
    return await call_next(request)


# Shared mutable state protected by a lock.
_state_lock = threading.Lock()
# One verification at a time per engine: the first-start check (#635) and a
# Verify click must not load the model twice or write test_output.wav together.
_verify_locks: dict[str, threading.Lock] = {}
_plugins: list[LoadedPlugin] = []
_plugins_dir: Path = PLUGINS_DIR
# engine_id -> its place in ``_plugins`` while its update is being swapped in.
_update_slots: dict[str, int] = {}
# task_id -> cancellation monotonic timestamp (COR-B-4). A bare set here grew
# unboundedly over server uptime: the normal cancel->synthesize->discard flow
# (the /synthesize finally block below) only ever cleans up a task_id that
# actually reaches /synthesize. A task cancelled but never synthesized (a
# fan-out child cancelled before its own /synthesize runs, or a job cancelled
# while still queued) left a permanent entry with no eviction path. Storing a
# timestamp lets `_sweep_cancelled_tasks` bound growth without changing
# `_is_task_cancelled`'s semantics for any cancellation within the TTL window.
# Keyed by (task_id, attempt_id) (#393): attempt_id "" is the whole-task
# marker a user cancel sets; a timed-out attempt sets only its own key, so a
# retry of the same task id (a new attempt id) is not cancelled by it.
_cancelled_tasks: dict[tuple[str, str], float] = {}
_CANCELLED_TASK_TTL_SECONDS = 300.0
_ready_port: int | None = None
# Syntheses currently inside an engine call. A plugin refresh shuts the old
# engines down, which would kill these mid-render, so refresh refuses instead.
_active_syntheses = 0
# task_id -> number of its attempts currently inside an engine call (#462).
# A finishing attempt clears the whole-task cancel marker only when it was the
# last live attempt, so a user cancel still stops a retry that is running.
_live_task_attempts: dict[str, int] = {}


def _is_task_cancelled(task_id: str, attempt_id: str = "") -> bool:
    """Thread-safe membership check; _cancelled_tasks is mutated under _state_lock.

    True for a whole-task marker or a marker for this exact attempt.
    """
    with _state_lock:
        return (task_id, "") in _cancelled_tasks or (
            bool(attempt_id) and (task_id, attempt_id) in _cancelled_tasks
        )


def _sweep_cancelled_tasks(now: float | None = None) -> None:
    """Evict cancellation markers older than ``_CANCELLED_TASK_TTL_SECONDS``.

    Callers must already hold ``_state_lock`` (this function does not acquire
    it itself, so it can be composed with the add-then-sweep sequence in
    ``cancel_task`` under a single critical section).
    """
    cutoff = (now if now is not None else time.monotonic()) - _CANCELLED_TASK_TTL_SECONDS
    stale_ids = [tid for tid, cancelled_at in _cancelled_tasks.items() if cancelled_at < cutoff]
    for tid in stale_ids:
        del _cancelled_tasks[tid]


def set_ready_port(port: int) -> None:
    """Configure the port announced by the startup readiness hook."""
    global _ready_port
    _ready_port = port


def _plugin_by_id(engine_id: str) -> LoadedPlugin:
    """Return a loaded plugin by engine_id or raise 404."""
    with _state_lock:
        for p in _plugins:
            if p.engine_id == engine_id:
                return p
    raise HTTPException(status_code=404, detail=f"Engine not found: {engine_id}")


app.include_router(account_usage.build_router(lambda engine_id: _plugin_by_id(engine_id)))


# ---------------------------------------------------------------------------
# Startup / lifecycle helpers (called from tts_server.py entry point)
# ---------------------------------------------------------------------------

def load_plugins(plugins_dir: Path) -> None:
    """Discover and load all plugins.

    Called by the entry point after the server configuration is applied.
    Thread-safe — writes to the shared plugin list under the lock. Verification
    synthesis is intentionally not run here; plugin ``run_test()`` may generate
    audio and must only run from the explicit engine verify action on the Engines page.

    Args:
        plugins_dir: Absolute path to the ``tts_engines/`` directory.
    """
    global _plugins, _plugins_dir
    discovered = discover_plugins(plugins_dir)

    # Update state immediately so discovery results are visible to Studio.
    with _state_lock:
        _plugins = discovered
        _plugins_dir = plugins_dir

    logger.info("Discovered %d plugin(s) from %s. Verification is manual.", len(discovered), plugins_dir)


def _announce_ready() -> None:
    """Announce readiness only after the ASGI app has fully started."""
    plugin_staging.sweep_orphaned_staging_dirs(_plugins_dir)
    if _ready_port is not None:
        print(f"READY:{_ready_port}", flush=True)


# ---------------------------------------------------------------------------
# Pydantic request models
# ---------------------------------------------------------------------------

class SynthesizeRequest(BaseModel):
    engine_id: str
    text: str
    output_path: str
    voice_ref: str | None = None
    settings: dict[str, Any] = {}
    language: str = "en"
    script: Optional[list[dict[str, Any]]] = None
    task_id: Optional[str] = None
    # Per-attempt id (#393): lets a cancel target one attempt of a task id.
    attempt_id: Optional[str] = None


class PreviewRequest(BaseModel):
    engine_id: str
    text: str
    output_path: str
    voice_ref: str | None = None
    settings: dict[str, Any] = {}
    language: str = "en"
    task_id: Optional[str] = None


class PreviewGithubRequest(BaseModel):
    git_url: str
    # Exact commit to stage; sent only for an official registry repo.
    commit: Optional[str] = None


class SettingsUpdateRequest(BaseModel):
    settings: dict[str, Any]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/health")
def health() -> JSONResponse:
    """Overall server health and per-engine status."""
    try:
        with _state_lock:
            plugins_snapshot = list(_plugins)
        payload = build_health_response(plugins_snapshot)
        status_code = 200 if payload["status"] == "ok" else 207
        return JSONResponse(content=payload, status_code=status_code)
    except Exception:
        logger.exception("Health check failed")
        return JSONResponse(content={"status": "error"}, status_code=500)


@app.get("/ready")
def ready() -> JSONResponse:
    """Cheap readiness probe used by the Studio watchdog."""
    return JSONResponse(content={"status": "ready"}, status_code=200)


@app.get("/engines")
def list_engines() -> list[dict[str, Any]]:
    """List all loaded engine plugins."""
    try:
        with _state_lock:
            plugins_snapshot = list(_plugins)
        result = []
        for plugin in plugins_snapshot:
            settings = load_settings(plugin.plugin_dir)
            result.append(build_engine_detail(plugin, settings))
        return result
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to list engines")
        raise HTTPException(status_code=500, detail="Failed to list engines.")


@app.get("/engines/{engine_id}")
def get_engine(engine_id: str) -> dict[str, Any]:
    """Get detail for a single engine."""
    try:
        plugin = _plugin_by_id(engine_id)
        settings = load_settings(plugin.plugin_dir)
        return build_engine_detail(plugin, settings)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to get engine %s", engine_id)
        raise HTTPException(status_code=500, detail="Failed to retrieve engine detail.")


@app.get("/engines/{engine_id}/voices")
def get_engine_voices(engine_id: str) -> dict[str, Any]:
    """List the engine's own voices (engines declaring the ``stock_voices`` feature).

    A plain ``def`` so FastAPI runs the engine's network call in its threadpool.
    The engine's error text is neither returned nor logged: it may hold the key.
    """
    plugin = _plugin_by_id(engine_id)
    try:
        voices = list_stock_voices(plugin, load_settings(plugin.plugin_dir))
    except StockVoicesNotOffered:
        raise HTTPException(status_code=404, detail="This engine does not offer stock voices.") from None
    except Exception as exc:
        correlation_id = log_vendor_failure(logger, "Listing voices", engine_id, exc)
        raise HTTPException(
            status_code=502,
            detail={
                "code": "voices_unavailable",
                "message": "The engine could not list its voices. Check its settings on the Engines page.",
                "correlation_id": correlation_id,
            },
        ) from None
    return {"engine_id": engine_id, "voices": voices}


@app.get("/engines/{engine_id}/settings")
def get_engine_settings(engine_id: str) -> dict[str, Any]:
    """Get current persisted settings for an engine.

    Secret fields (marked ``"secret": true`` in ``settings_schema.json``) are
    masked as ``"***"`` so they never reach the client in plain text.
    """
    plugin = _plugin_by_id(engine_id)
    settings = load_settings(plugin.plugin_dir)
    schema = _load_settings_schema(plugin.plugin_dir)
    return redact_secret_settings(settings, schema)


@app.put("/engines/{engine_id}/settings")
def update_engine_settings(
    engine_id: str, body: SettingsUpdateRequest
) -> dict[str, Any]:
    """Update and persist settings for an engine.

    Settings are validated against the engine's schema before saving.
    """
    plugin = _plugin_by_id(engine_id)

    try:
        schema = plugin.engine.settings_schema()
    except Exception as exc:
        schema = {}
    if not schema and getattr(plugin, "settings_schema", None):
        schema = plugin.settings_schema

    current = load_settings(plugin.plugin_dir)

    # Filter out 'enabled' which is handled at the registry level, not engine settings level
    settings_to_merge = {k: v for k, v in body.settings.items() if k != "enabled"}

    # Engines with no configurable settings (e.g. delegation-only orchestrators
    # like "mixed") legitimately have no schema — only fail if there are
    # actual schema-governed fields to validate against.
    if settings_to_merge and not schema:
        raise HTTPException(
            status_code=500,
            detail="Could not retrieve settings schema: engine provides no settings_schema",
        )

    merged, errors = merge_settings(current, settings_to_merge, schema)

    # Re-inject 'enabled' so can_enable_engine sees it
    if "enabled" in body.settings:
        merged["enabled"] = body.settings["enabled"]

    if errors:
        raise HTTPException(
            status_code=422,
            detail={"message": "Settings validation failed", "errors": errors},
        )

    enabled_val = merged.get("enabled")
    if bool(enabled_val):
        can_enable, reason = can_enable_engine(
            plugin.engine_id,
            current_settings=merged,
            built_in=is_built_in(plugin.engine_id),
            # Changing a setting on an engine already on is not turning it on. Saving clears
            # verification, so asking for it here left no way back to a working setting.
            verified=bool(getattr(plugin, "verified", False))
            or (bool(current.get("enabled")) and "enabled" not in body.settings),
            status=engine_status(plugin, current_settings=merged),
            behavior=plugin.manifest.get("behavior"),
        )
        if not can_enable:
            raise HTTPException(status_code=400, detail=reason or "Engine cannot be enabled yet.")

    try:
        # Check if settings changed (excluding enabled state)
        sensitive_changed = False
        for k, v in merged.items():
            if k == "enabled":
                continue
            if current.get(k) != v:
                sensitive_changed = True
                break

        save_settings(plugin.plugin_dir, merged)

        if sensitive_changed:
            logger.info("Settings changed for %s, clearing verification state", engine_id)
            plugin.verified = False
            plugin.verification_error = "Settings changed. Please re-verify."

            # Update state.json
            from app.tts_server.settings_store import save_state, calculate_verification_metadata  # noqa: PLC0415
            state = {
                "verified": False,
                "verification_error": plugin.verification_error,
                "last_verified_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "metadata": calculate_verification_metadata(plugin.plugin_dir, plugin.manifest),
            }
            save_state(plugin.plugin_dir, state)

    except OSError as exc:
        logger.exception("Could not save settings for engine %s", engine_id)
        raise HTTPException(status_code=500, detail="Could not save settings.")

    # NOTE: if logging is ever added for the merged dict, use
    # redact_secret_settings(merged, schema) before writing to logs.
    # verification_cleared tells the client this save left the engine needing
    # a fresh verification, so it can run one at once (#568).
    return {
        "ok": True,
        "settings": redact_secret_settings(merged, schema),
        "verification_cleared": sensitive_changed,
    }


@app.delete("/engines/{engine_id}/settings/{setting_key}")
def clear_engine_setting(engine_id: str, setting_key: str) -> dict[str, Any]:
    """Clear a read-only computed engine setting.

    Read-only computed values are excluded from verification hashes, so this
    reset does not invalidate plugin verification.
    """
    plugin = _plugin_by_id(engine_id)

    try:
        schema = plugin.engine.settings_schema()
    except Exception:
        schema = {}
    if not schema and getattr(plugin, "settings_schema", None):
        schema = plugin.settings_schema
    if not schema:
        raise HTTPException(
            status_code=500,
            detail="Could not retrieve settings schema: engine provides no settings_schema",
        )

    properties = schema.get("properties", {})
    prop = properties.get(setting_key) if isinstance(properties, dict) else None
    if not prop:
        raise HTTPException(status_code=404, detail=f"Unknown setting: {setting_key}")
    if not prop.get("readOnly"):
        raise HTTPException(
            status_code=400,
            detail="Only read-only computed settings can be reset.",
        )

    if setting_key == COMPUTER_SPEED_MULTIPLIER_KEY:
        result = clear_engine_computer_speed_baseline(engine_id)
        return {
            "status": "ok",
            "engine_id": engine_id,
            "setting": setting_key,
            "cleared": True,
            "value": None,
            **result,
        }

    current = load_settings(plugin.plugin_dir)
    if setting_key in current:
        current.pop(setting_key, None)
        save_settings(plugin.plugin_dir, current)

    return {
        "status": "ok",
        "engine_id": engine_id,
        "setting": setting_key,
        "cleared": True,
        "value": None,
    }


@app.post("/engines/{engine_id}/install")
def install_dependencies(engine_id: str) -> dict[str, Any]:
    """Trigger dependency installation for an engine."""
    plugin = _plugin_by_id(engine_id)

    # Engines with dependency_check="external" (BUG 1 fix) manage their heavy
    # deps in a separate, plugin-provisioned environment (e.g. xtts-env) --
    # `pip install -r requirements.txt` here would install them into the
    # *server's* venv instead, bloating it without fixing readiness (that
    # engine's check_env() checks the external env, not this one).
    if plugin.manifest.get("dependency_check") == "external":
        raise HTTPException(
            status_code=400,
            detail=(
                f"Engine {engine_id} manages its dependencies in a separate "
                "environment and can't be installed here. Re-run ./run.sh "
                "(or ./run.ps1) to provision it."
            ),
        )

    req_file = plugin.plugin_dir / "requirements.txt"
    if not req_file.is_file():
        return {"ok": True, "message": "No requirements.txt found for this engine."}

    import subprocess
    import sys
    from app.tts_server.plugin_loader import _check_dependencies

    logger.info("Installing dependencies for %s from %s", engine_id, req_file)
    try:
        # Use sys.executable to ensure we use the same venv.
        cmd = [sys.executable, "-m", "pip", "install", "-r", str(req_file)]
        result = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if result.returncode != 0:
            output = "\n".join(
                part.strip()
                for part in (result.stderr, result.stdout)
                if part and part.strip()
            )
            output = output[-4000:]
            detail = (
                f"Dependency installation failed for {engine_id} "
                f"(exit {result.returncode})."
            )
            if output:
                detail = f"{detail}\n{output}"
            logger.error("Pip install failed for %s: %s", engine_id, detail)
            raise HTTPException(status_code=500, detail=detail)

        # Re-check dependencies and update plugin state.
        deps_ok, missing = _check_dependencies(plugin.plugin_dir)
        plugin.dependencies_satisfied = deps_ok
        plugin.missing_dependencies = missing

        # If dependencies are now satisfied, try to recover the plugin state.
        if deps_ok:
            if plugin.engine is not None:
                # Re-run check_env to update setup_message.
                try:
                    ok, msg = call_check_env(plugin.engine, plugin.plugin_dir)
                    if ok:
                        plugin.setup_message = None
                    else:
                        plugin.setup_message = str(msg or "Setup required.")
                except Exception as exc:
                    log_vendor_failure(logger, "check_env()", engine_id, exc)
                    plugin.setup_message = "check_env() crashed (see server logs)."
            elif plugin.load_error:
                # Attempt to reload the plugin entirely.
                from app.tts_server.plugin_loader import _load_plugin  # noqa: PLC0415
                try:
                    new_plugin = _load_plugin(plugin_dir=plugin.plugin_dir, folder_name=plugin.folder_name)
                    # Update our shared state with the new loaded plugin.
                    with _state_lock:
                        for i, p in enumerate(_plugins):
                            if p.engine_id == engine_id:
                                _plugins[i] = new_plugin
                                plugin = new_plugin
                                break
                except Exception as exc:
                    logger.debug("Reload after install failed for %s: %s", engine_id, exc)

        return {
            "ok": True,
            "message": f"Successfully installed dependencies for {engine_id}",
            "dependencies_satisfied": deps_ok,
            "missing_dependencies": missing,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected error installing dependencies for %s", engine_id)
        raise HTTPException(status_code=500, detail="Internal engine error.") from exc


@app.get("/engines/{engine_id}/data-size")
def get_engine_data_size(engine_id: str) -> dict[str, int]:
    """Return the byte size of deletable data under plugin_data/<engine_id>/."""
    from app.tts_server import settings_store  # noqa: PLC0415

    try:
        settings_store.validate_engine_id(engine_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid engine id.") from exc
    return {"bytes": settings_store.engine_data_size(engine_id)}


@app.delete("/engines/{engine_id}")
def delete_engine(engine_id: str, delete_data: bool = False) -> dict[str, Any]:
    """Uninstall a plugin by shutting it down and deleting its directory."""
    plugin = _plugin_by_id(engine_id)

    # Protect built-in plugins from deletion.
    if is_built_in(plugin.engine_id):
        raise HTTPException(
            status_code=403,
            detail="Built-in plugins cannot be uninstalled.",
        )

    # 1. Shutdown the engine.
    if plugin.engine is not None:
        try:
            plugin.engine.shutdown()
        except Exception as exc:
            logger.warning("Shutdown failed during deletion for %s: %s", engine_id, exc)

    # 2. Delete the directory.
    from app.tts_server.plugin_staging import delete_tree, discard_update_backup  # noqa: PLC0415
    discard_update_backup(plugin.plugin_dir.parent, plugin.plugin_dir.name)
    try:
        if plugin.plugin_dir.exists():
            delete_tree(plugin.plugin_dir)
            logger.info("Deleted plugin directory: %s", plugin.plugin_dir)
    except OSError as exc:
        logger.error("Failed to delete plugin directory %s: %s", plugin.plugin_dir, exc)
        raise HTTPException(
            status_code=500,
            detail="Failed to delete plugin directory.",
        ) from exc

    # 3. Drop this install's self-test result and audio. They live in
    # plugin data, so they would otherwise outlive the folder;
    # the engine's settings in the same directory are kept on purpose.
    from app.engines.test_metadata import last_test_path, engine_test_audio_path  # noqa: PLC0415
    try:
        last_test_path(plugin.engine_id).unlink(missing_ok=True)
        engine_test_audio_path(plugin.engine_id).unlink(missing_ok=True)
    except (ValueError, OSError) as exc:
        logger.warning("Could not remove the test result for %s: %s", engine_id, exc)

    # 4. Remove from memory.
    with _state_lock:
        global _plugins
        _plugins = [p for p in _plugins if p.engine_id != engine_id]

    data_deleted = False
    raw_errors: list[str] = []
    if delete_data:
        from app.tts_server import settings_store  # noqa: PLC0415

        try:
            res = settings_store.delete_engine_data(plugin.engine_id)
            raw_errors = list(res.get("errors") or [])
            if raw_errors:
                logger.warning(
                    "Data deletion had %d error(s) for %s: %s",
                    len(raw_errors),
                    engine_id,
                    raw_errors,
                )
            data_deleted = len(raw_errors) == 0
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning("Data deletion failed for %s: %s", engine_id, exc)
            raw_errors = ["Data deletion failed."]

    data_error_count = len(raw_errors)
    data_errors = (
        ["Some downloaded files could not be deleted."] if data_error_count else []
    )
    return {
        "ok": True,
        "message": f"Successfully uninstalled plugin {engine_id}",
        "data_deleted": data_deleted,
        "data_error_count": data_error_count,
        "data_errors": data_errors,
    }


@app.post("/engines/{engine_id}/verify")
def reverify_engine(engine_id: str) -> dict[str, Any]:
    """Re-run verification synthesis for an engine."""
    plugin = _plugin_by_id(engine_id)
    with _state_lock:
        verify_lock = _verify_locks.setdefault(plugin.engine_id, threading.Lock())
    with verify_lock:
        result = verify_plugin(plugin)
        plugin.verified = bool(result.ok)
        plugin.verification_error = None if result.ok else result.error
    return {
        "engine_id": engine_id,
        "ok": result.ok,
        "duration_sec": result.duration_sec,
        "error": result.error,
    }


class CancelRequest(BaseModel):
    attempt_id: Optional[str] = None


@app.post("/tasks/{task_id}/cancel")
def cancel_task(task_id: str, body: Optional[CancelRequest] = None) -> dict[str, Any]:
    """Mark a task (or one attempt of it) as cancelled so synthesis can terminate it."""
    attempt_id = (body.attempt_id if body and body.attempt_id else "")
    with _state_lock:
        _cancelled_tasks[(task_id, attempt_id)] = time.monotonic()
        # Bound growth (COR-B-4): sweep stale markers on every new cancellation
        # instead of only ever discarding on a matching /synthesize call.
        _sweep_cancelled_tasks()
    logger.info("Task %s marked for cancellation", task_id)
    return {"ok": True, "task_id": task_id, "attempt_id": attempt_id or None}


def _engine_readiness_status(plugin) -> str:
    """Resolve engine status with the persisted settings, like /engines does.

    Settings-keyed engines (e.g. an API key stored in engine settings) report
    needs_setup when check_env runs without them.
    """
    try:
        current_settings = load_settings(plugin.plugin_dir)
    except Exception:
        current_settings = {}
    return engine_status(plugin, current_settings=current_settings)


@app.post("/synthesize")
async def synthesize(body: SynthesizeRequest) -> dict[str, Any]:
    """Synthesize audio for a text request."""
    from app.engines.voice.sdk import TTSRequest  # noqa: PLC0415
    from app.engines.voice.sdk import TTSResult  # noqa: PLC0415

    plugin = _plugin_by_id(body.engine_id)

    status = _engine_readiness_status(plugin)
    if status in {"needs_setup", "invalid_config"}:
        raise HTTPException(
            status_code=503,
            detail=f"Engine {body.engine_id} is not ready (status: {status})",
        )
    if getattr(plugin, "verification_error", None):
        logger.error("Engine %s failed verification: %s", body.engine_id, plugin.verification_error)
        raise HTTPException(
            status_code=503,
            detail=f"Engine {body.engine_id} failed verification.",
        )
    if not plugin.verified:
        raise HTTPException(
            status_code=503,
            detail=f"Engine {body.engine_id} has not passed verification.",
        )

    # Load persisted settings and merge with request overrides.
    persisted = load_settings(plugin.plugin_dir)
    merged_settings = {**persisted, **body.settings}

    # Internal hook dispatch
    h = plugin.engine.hooks()

    # 1. preprocess_request (operates on a mutable dict)
    request_dict = {
        "engine_id": body.engine_id,
        "script_text": body.text,
        "output_path": body.output_path,
        "reference_audio_path": body.voice_ref,
        "settings": merged_settings,
        "language": body.language,
        "script": body.script,
    }
    h.preprocess_request(request_dict)

    # 2. select_voice
    profile_id = str(merged_settings.get("voice_profile_id") or "").strip()
    if profile_id:
        resolved = h.select_voice(profile_id, merged_settings)
        if resolved:
            request_dict["voice_id"] = resolved

    # Convert back to immutable TTSRequest
    req = TTSRequest(
        text=str(request_dict.get("script_text", body.text)),
        output_path=str(request_dict.get("output_path", body.output_path)),
        voice_ref=request_dict.get("reference_audio_path") or body.voice_ref,  # type: ignore[arg-type]
        settings=request_dict.get("settings", merged_settings),  # type: ignore[arg-type]
        language=str(request_dict.get("language", body.language)),
        script=request_dict.get("script") or body.script,  # type: ignore[arg-type]
        task_id=body.task_id,
        cancel_check=lambda: _is_task_cancelled(body.task_id, body.attempt_id or "") if body.task_id else False,
    )

    global _active_syntheses  # noqa: PLW0603
    with _state_lock:
        _active_syntheses += 1
        if body.task_id:
            _live_task_attempts[body.task_id] = _live_task_attempts.get(body.task_id, 0) + 1
    try:
        ok, msg = plugin.engine.check_request(req)
        if not ok:
            raise _validation_failure(body.engine_id, req, msg)

        # Offload the blocking engine call to a threadpool so the ASGI event loop
        # can service other requests concurrently.  Starlette's default anyio thread
        # limiter (40 threads) comfortably exceeds any realistic per-engine cap (≤8).
        result = await run_in_threadpool(plugin.engine.synthesize, req)
    except HTTPException:
        raise
    except Exception as exc:
        correlation_id = uuid.uuid4().hex[:12]
        logger.error(
            "Synthesis raised for engine %s [correlation_id=%s]",
            body.engine_id,
            correlation_id,
            exc_info=True,
        )
        raise _synthesis_failure(_classify_synthesis_exception(exc), correlation_id) from None
    finally:
        with _state_lock:
            _active_syntheses -= 1
            # Cleanup cancellation flags after this attempt: always its own
            # marker; the whole-task marker only once no attempt of the task is
            # still live, so a user cancel keeps stopping a running retry (#462).
            if body.task_id:
                remaining = _live_task_attempts.get(body.task_id, 1) - 1
                if remaining > 0:
                    _live_task_attempts[body.task_id] = remaining
                else:
                    _live_task_attempts.pop(body.task_id, None)
                if body.attempt_id:
                    _cancelled_tasks.pop((body.task_id, body.attempt_id), None)
                if remaining <= 0:
                    _cancelled_tasks.pop((body.task_id, ""), None)

    if not result.ok:
        correlation_id = uuid.uuid4().hex[:12]
        caught = getattr(result, "exception", None)
        if not isinstance(caught, BaseException):
            caught = None
        # One record carries the correlation id, the engine's text, and (when the
        # engine caught an exception) its traceback.
        logger.error(
            "Synthesis failed for engine %s [correlation_id=%s]: %s",
            body.engine_id,
            correlation_id,
            result.error,
            exc_info=(type(caught), caught, caught.__traceback__) if caught is not None else None,
        )
        code = _classify_synthesis_exception(caught) if caught is not None else "synthesis_failed"
        raise _synthesis_failure(code, correlation_id)

    # 3. postprocess_audio
    if result.output_path:
        h.postprocess_audio(result.output_path, merged_settings)

    # 4. check_output QA hook — failure-isolated: a crashing hook logs + accepts.
    try:
        qa_ok, qa_reason = plugin.engine.check_output(req, result)
    except Exception:
        logger.warning(
            "check_output() raised for engine %s — treating as accepted",
            body.engine_id,
            exc_info=True,
        )
        qa_ok, qa_reason = True, "OK"

    if not qa_ok:
        # Delete the rejected artifact so it never enters the validated-artifact cache.
        if result.output_path:
            try:
                import os as _os
                _os.remove(result.output_path)
            except OSError:
                logger.warning(
                    "Could not delete rejected artifact %s for engine %s",
                    result.output_path,
                    body.engine_id,
                )
        logger.warning(
            "Engine %s rejected its own output: %s",
            body.engine_id,
            qa_reason,
        )
        return JSONResponse(
            content={"ok": False, "error": "output_rejected", "reason": qa_reason},
            status_code=422,
        )

    timing_dict = None
    if getattr(result, "timing", None) is not None:
        t = result.timing
        from app.utils.render_timing import get_timing_val as get_val, derive_segment_timing_fields

        segments_raw = get_val(t, "segments")
        segments_list = None
        if segments_raw is not None:
            segments_list = []
            for s in segments_raw:
                segments_list.append({
                    "segment_id": get_val(s, "segment_id"),
                    "render_started_at": get_val(s, "render_started_at"),
                    "render_completed_at": get_val(s, "render_completed_at"),
                    "chars": get_val(s, "chars")
                })

        engine_activity_started_at = get_val(t, "engine_activity_started_at")
        chapter_render_started_at = get_val(t, "chapter_render_started_at")
        chapter_render_completed_at = get_val(t, "chapter_render_completed_at")
        model_load_seconds = None
        synthesis_duration_seconds = None
        sum_segment_render_seconds = None
        inter_group_overhead_seconds = None

        if chapter_render_started_at is not None and chapter_render_completed_at is not None:
            if engine_activity_started_at is not None:
                model_load_seconds = chapter_render_started_at - engine_activity_started_at

            valid_segments = [
                s for s in (segments_list or [])
                if s.get("render_started_at") is not None and s.get("render_completed_at") is not None
            ]
            synthesis_duration_seconds, sum_segment_render_seconds, inter_group_overhead_seconds = (
                derive_segment_timing_fields(
                    chapter_render_started_at=chapter_render_started_at,
                    chapter_render_completed_at=chapter_render_completed_at,
                    segments=valid_segments,
                )
            )

        timing_dict = {
            "chapter_render_started_at": chapter_render_started_at,
            "chapter_render_completed_at": chapter_render_completed_at,
            "engine_activity_started_at": engine_activity_started_at,
            "segments": segments_list,
            "model_load_seconds": model_load_seconds,
            "synthesis_duration_seconds": synthesis_duration_seconds,
            "sum_segment_render_seconds": sum_segment_render_seconds,
            "inter_group_overhead_seconds": inter_group_overhead_seconds,
        }

    response_payload = {
        "ok": True,
        "engine_id": body.engine_id,
        "output_path": result.output_path,
        "duration_sec": result.duration_sec,
        "warnings": result.warnings,
    }
    if timing_dict is not None:
        response_payload["timing"] = timing_dict

    return response_payload


@app.post("/preview")
def preview(body: PreviewRequest) -> dict[str, Any]:
    """Run a lightweight preview synthesis."""
    from app.engines.voice.sdk import TTSRequest  # noqa: PLC0415

    plugin = _plugin_by_id(body.engine_id)

    persisted = load_settings(plugin.plugin_dir)
    merged_settings = {**persisted, **body.settings}

    # Internal hook dispatch
    h = plugin.engine.hooks()

    # 1. preprocess_request
    request_dict = {
        "engine_id": body.engine_id,
        "script_text": body.text,
        "output_path": body.output_path,
        "reference_audio_path": body.voice_ref,
        "settings": merged_settings,
        "language": body.language,
    }
    h.preprocess_request(request_dict)

    # 2. select_voice
    profile_id = str(merged_settings.get("voice_profile_id") or "").strip()
    if profile_id:
        resolved = h.select_voice(profile_id, merged_settings)
        if resolved:
            request_dict["voice_id"] = resolved

    # Convert back to immutable TTSRequest
    req = TTSRequest(
        text=str(request_dict.get("script_text", body.text)),
        output_path=str(request_dict.get("output_path", body.output_path)),
        voice_ref=request_dict.get("reference_audio_path") or body.voice_ref,  # type: ignore[arg-type]
        settings=request_dict.get("settings", merged_settings),  # type: ignore[arg-type]
        language=str(request_dict.get("language", body.language)),
    )

    ok, msg = plugin.engine.check_request(req)
    if not ok:
        raise _validation_failure(body.engine_id, req, msg)

    result = plugin.engine.preview(req)

    if not result.ok:
        logger.error("Preview failed for engine %s: %s", body.engine_id, result.error)
        caught = getattr(result, "exception", None)
        if isinstance(caught, BaseException) and _classify_synthesis_exception(caught) == "quota_exceeded":
            # The one preview failure a person can act on, so it keeps its code.
            raise _synthesis_failure("quota_exceeded", uuid.uuid4().hex[:12])
        raise HTTPException(
            status_code=500,
            detail="Preview failed.",
        )

    # 3. postprocess_audio
    if result.output_path:
        h.postprocess_audio(result.output_path, merged_settings)

    return {
        "ok": True,
        "engine_id": body.engine_id,
        "output_path": result.output_path,
        "duration_sec": result.duration_sec,
        "warnings": result.warnings,
    }


@app.post("/engines/{engine_id}/plan")
def plan_synthesis(engine_id: str, body: SynthesizeRequest) -> dict[str, Any]:
    """Query an engine for its preferred synthesis plan."""
    from app.engines.voice.sdk import TTSRequest  # noqa: PLC0415
    from dataclasses import asdict  # noqa: PLC0415

    plugin = _plugin_by_id(engine_id)
    persisted = load_settings(plugin.plugin_dir)
    merged_settings = {**persisted, **body.settings}

    req = TTSRequest(
        text=body.text,
        output_path=body.output_path,
        voice_ref=body.voice_ref,
        settings=merged_settings,
        language=body.language,
        script=body.script,
    )

    plan = plugin.engine.hooks().plan_synthesis(req)
    return asdict(plan)


@app.post("/plugins/refresh")
def refresh_plugins() -> dict[str, Any]:
    """Re-scan the plugins directory without restarting the TTS Server.

    Newly added plugins are loaded with persisted verification state only.
    Removed plugins are unloaded. Existing plugins that are already loaded are
    not reloaded unless their folder was removed and re-added.

    Refused with 409 while any synthesis is running: shutting an engine down
    mid-render would kill it, so the old plugins stay loaded until it finishes.
    Refused with 409 while an engine is being updated too.
    """
    global _plugins  # noqa: PLW0603
    with _state_lock:
        current_dir = _plugins_dir
        busy = _active_syntheses > 0
        updating = bool(_update_slots)
    if busy:
        raise HTTPException(
            status_code=409,
            detail="A render is in progress. Try again when it has finished.",
        )
    if updating:
        # An engine being updated is unlisted until it is put back; loading it here lists it twice.
        raise HTTPException(
            status_code=409,
            detail="An engine update is in progress. Try again when it has finished.",
        )

    on_disk = {
        entry.name
        for entry in current_dir.iterdir()
        if entry.is_dir() and PLUGIN_FOLDER_RE.match(entry.name)
    } if current_dir.is_dir() else set()

    # A plugin that stays loaded is never shut down or re-instantiated: its
    # warm workers may be mid-render. Plugins that failed to load (no engine)
    # are retried so fixing a manifest in place takes effect on refresh.
    with _state_lock:
        staying = [p for p in _plugins if p.folder_name in on_disk and p.engine is not None]
        removed = [p for p in _plugins if p.folder_name not in on_disk]
    staying_folders = {p.folder_name for p in staying}

    for plugin in removed:
        if plugin.engine is None:
            continue
        try:
            plugin.engine.shutdown()
        except Exception:
            logger.debug("shutdown() raised for %s", plugin.folder_name)

    added = discover_plugins(
        current_dir,
        only_folders=(on_disk - staying_folders),
        known_engine_ids={p.engine_id: p.folder_name for p in staying},
    ) if current_dir.is_dir() else []

    with _state_lock:
        _plugins = staying + added
        new_count = len(_plugins)

    return {
        "ok": True,
        "loaded_count": new_count,
    }


def is_rendering() -> bool:
    with _state_lock:
        return _active_syntheses > 0


def take_plugin_for_update(engine_id: str) -> tuple[LoadedPlugin | None, dict[str, str]]:
    """Unlist a loaded plugin so no new render reaches it, unless a render is running.

    Returns the plugin (None when busy or not loaded) and the other engines' id to folder map.
    The caller hands a plugin back with ``put_plugin_back``.
    """
    with _state_lock:
        others = {p.engine_id: p.folder_name for p in _plugins if p.engine_id != engine_id}
        if _active_syntheses > 0:
            return None, others
        index = next((i for i, p in enumerate(_plugins) if p.engine_id == engine_id), None)
        if index is None:
            return None, others
        old = _plugins[index]
        _update_slots[engine_id] = index
        del _plugins[index]
        return old, others


def put_plugin_back(old: LoadedPlugin, plugin: LoadedPlugin | None) -> None:
    """List ``plugin`` where ``old`` was; ``None`` (nothing loadable) leaves the engine unlisted."""
    with _state_lock:
        index = _update_slots.pop(old.engine_id, len(_plugins))
        if plugin is not None:
            _plugins.insert(min(index, len(_plugins)), plugin)


class UpdatePluginRequest(BaseModel):
    engine_id: str
    git_url: str
    commit: str
    # The reviewed version the commit was promised to hold.
    version: str | None = None


@app.post("/plugins/update")
def update_plugin(body: UpdatePluginRequest) -> dict[str, Any]:
    """Replace an installed plugin with a pinned commit; the old version returns if the new one fails."""
    return plugin_staging.update_installed_plugin(
        engine_id=body.engine_id, git_url=body.git_url, commit=body.commit, plugins_dir=_plugins_dir,
        version=body.version,
    )


async def _read_capped_plugin_upload(file: UploadFile) -> bytes:
    """Read an uploaded plugin .zip capped at ``plugin_staging.MAX_PLUGIN_UPLOAD_BYTES``.

    Reading one byte past the cap (rather than reading everything and
    measuring ``len()`` afterward) means an oversized upload never gets fully
    buffered before it's rejected (issue #219a).
    """
    content = await file.read(plugin_staging.MAX_PLUGIN_UPLOAD_BYTES + 1)
    if len(content) > plugin_staging.MAX_PLUGIN_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Plugin upload exceeds the maximum allowed size.")
    return content


@app.post("/plugins/import")
async def import_plugin(file: UploadFile = File(...)) -> dict[str, Any]:
    """Import a plugin from a .zip file."""
    content = await _read_capped_plugin_upload(file)
    return plugin_staging.import_plugin_zip(content=content, filename=file.filename, plugins_dir=_plugins_dir)


@app.post("/plugins/preview")
async def preview_plugin(file: UploadFile = File(...)) -> dict[str, Any]:
    """Stage a plugin zip and return manifest metadata + requirements WITHOUT installing.

    Returns ``{ok, engine_id, display_name, version, requirements, staging_token}``
    where ``requirements`` is the list of non-comment lines from ``requirements.txt``
    (empty list if no requirements file is present).  The caller MUST either
    POST ``/plugins/confirm/{token}`` to complete the install or
    DELETE ``/plugins/staging/{token}`` to discard.
    """
    content = await _read_capped_plugin_upload(file)
    return plugin_staging.preview_plugin_zip(content=content, filename=file.filename, plugins_dir=_plugins_dir)


@app.post("/plugins/preview_github")
def preview_github_plugin(body: PreviewGithubRequest) -> dict[str, Any]:
    """Stage a GitHub plugin repo and return manifest metadata + requirements WITHOUT installing.

    Returns ``{ok, engine_id, display_name, version, requirements, staging_token}``.
    The caller MUST either POST ``/plugins/confirm/{token}`` to complete the install or
    DELETE ``/plugins/staging/{token}`` to discard.
    """
    return plugin_staging.preview_github_repo(git_url=body.git_url, plugins_dir=_plugins_dir, commit=body.commit)


@app.post("/plugins/confirm/{token}")
def confirm_plugin_import(token: str) -> dict[str, Any]:
    """Complete a staged plugin import.

    Moves the staging directory to the final plugin location and loads the plugin.
    The staging entry is removed regardless of outcome.
    """
    return plugin_staging.confirm_staged_plugin(token=token, plugins_dir=_plugins_dir)


@app.delete("/plugins/staging/{token}")
def cancel_plugin_staging(token: str) -> dict[str, Any]:
    """Discard a staged plugin import and clean up the staging directory."""
    return plugin_staging.cancel_staged_plugin(token=token)


@app.get("/engines/{engine_id}/requirements")
def get_engine_requirements(engine_id: str) -> dict[str, Any]:
    """Return the requirements.txt lines for an installed engine.

    Returns ``{ok, engine_id, requirements: list[str]}`` where ``requirements``
    is the list of non-comment, non-empty lines.  Returns an empty list when
    no ``requirements.txt`` is present.
    """
    plugin = _plugin_by_id(engine_id)
    req_file = plugin.plugin_dir / "requirements.txt"
    if not req_file.is_file():
        return {"ok": True, "engine_id": engine_id, "requirements": []}

    try:
        req_text = req_file.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        logger.warning("Could not read requirements.txt for %s: %s", engine_id, exc)
        raise HTTPException(status_code=500, detail="Could not read requirements file.") from exc

    return {
        "ok": True,
        "engine_id": engine_id,
        "requirements": plugin_staging._parse_requirements(req_text),
    }
