import uuid
import time
import json
import re
import shutil
import anyio
import logging
from pathlib import Path
from typing import Optional, List, Any
from fastapi import APIRouter, Form, UploadFile, File, Request, Depends, HTTPException
from ...core.request_origin import is_loopback_client
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, FileResponse
from ...core import config
from ...core.security import generate_tts_api_key
from ...db.state import get_settings, update_settings, get_jobs, put_job, update_job
from ...db.state_settings import ensure_tts_api_key

from ...orchestration.scheduler.resources import is_paused, set_paused
from ...db import list_speakers
from ...db.performance import get_render_stats, reset_render_stats
from ...db.insights import get_local_insights
from ...db.models import Job
from ...engines.system_resources import sample_resources
from ...engines.system_hardware import detect_hardware
from ...utils.pathing import safe_basename, safe_join_flat
from ..utils import read_preview
from . import cap_guard
# Compatibility for tests that monkeypatch these
VOICES_DIR = config.VOICES_DIR

logger = logging.getLogger(__name__)

# Fields that hold secrets and must never be returned in plain text.
_SECRET_FIELDS = {"tts_api_key", "huggingface_token"}
# Sentinel returned to the client when a secret field is set.
_REDACTED = "***"


def _detect_lan_ip() -> Optional[str]:
    """Best-effort local network IP for this machine.

    Opens a UDP socket toward a public address without sending any packets
    (UDP ``connect`` only asks the OS to pick an outbound route) purely to
    read back which local interface/IP the OS would use — the standard
    dependency-free trick for "what's my LAN IP".
    """
    import socket

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            return sock.getsockname()[0]
    except OSError:
        return None


def _redact_settings(settings: dict) -> dict:
    """Return a copy of *settings* with all secret fields redacted.

    A field that is set (non-empty string) is replaced with ``'***'``.
    A field that is unset/empty is replaced with ``''``.
    """
    out = dict(settings)
    for field in _SECRET_FIELDS:
        if field in out:
            out[field] = _REDACTED if out[field] else ""
    return out


def _unknown_engine_cap_keys(engine_caps: dict) -> set:
    """Return keys in *engine_caps* that aren't a real, currently-loaded engine_id.

    ``tts_engine_caps`` is keyed by engine_id only (see
    ``app.orchestration.scheduler.cap_settings``) — there is no other legitimate
    key shape, synthetic or otherwise (issue #235). Validated against the live
    plugin registry rather than a hardcoded list so a newly installed engine
    plugin is accepted without a code change.
    """
    from ...engines.bridge import create_voice_bridge

    bridge = create_voice_bridge()
    try:
        entries = bridge.describe_registry()
    except Exception as exc:
        # The caller's whole payload is inside a broad ``except Exception`` that
        # answers 200 — swallowing this here would silently discard every field
        # in the request, secret fields included. Fail loudly instead.
        raise HTTPException(
            status_code=503,
            detail="Cannot validate tts_engine_caps: engine registry is unavailable.",
        ) from exc
    known_ids = {entry.get("engine_id") for entry in entries if entry.get("engine_id")}
    if not known_ids:
        raise HTTPException(
            status_code=503,
            detail="Cannot validate tts_engine_caps: no engines are currently loaded.",
        )
    return {str(key) for key in engine_caps.keys() if str(key) not in known_ids}


def get_voices_dir() -> Path:
    return VOICES_DIR

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/system/resources")
def get_system_resources() -> dict:
    """Best-effort snapshot of host CPU/RAM/VRAM usage.

    VRAM fields are null when no NVIDIA GPU / nvidia-smi is available.
    """
    return sample_resources()


@router.get("/system/hardware")
def get_system_hardware() -> dict:
    """Host hardware class plus an optional Engines-page notice code."""
    return dict(detect_hardware())


def _build_runtime_services(request: Request) -> list[dict[str, Any]]:
    from ...engines.watchdog import get_watchdog

    services: list[dict[str, Any]] = []
    api_base_url = str(request.base_url).rstrip("/")
    services.append({
        "id": "backend",
        "label": "Backend API",
        "kind": "api",
        "url": api_base_url,
        "port": request.url.port,
        "healthy": True,
        "pingable": True,
        "status": "online",
        "message": "Responding to Studio API requests.",
        "can_restart": False,
    })

    watchdog = get_watchdog()
    if watchdog is None:
        services.append({
            "id": "tts_server",
            "label": "TTS Server",
            "kind": "tts_server",
            "url": None,
            "port": None,
            "healthy": False,
            "pingable": False,
            "status": "not running",
            "message": "The TTS Server watchdog has not started yet.",
            "can_restart": False,
        })
    else:
        healthy = watchdog.is_healthy()
        services.append({
            "id": "tts_server",
            "label": "TTS Server",
            "kind": "tts_server",
            "url": watchdog.get_url(),
            "port": watchdog.get_port(),
            "healthy": healthy,
            "pingable": healthy,
            "status": "healthy" if healthy else "unhealthy",
            "message": "Loaded plugins responded successfully." if healthy else "The TTS Server has stopped responding to health checks.",
            "can_restart": True,
            "circuit_open": watchdog.is_circuit_open(),
        })

    return services

@router.get("/home")
def api_home(
    request: Request,
    voices_dir: Path = Depends(get_voices_dir),
):
    """Returns initial data for the React SPA."""
    from .voices import list_speaker_profiles

    profiles = list_speaker_profiles()
    speakers = list_speakers()
    settings = get_settings()
    jobs = {j_id: job for j_id, job in get_jobs().items()}

    from ...db import list_projects
    projects = list_projects()

    from ...engines.bridge import create_voice_bridge
    from ...engines.errors import EngineUnavailableError
    from ...engines import first_start
    bridge = create_voice_bridge()
    try:
        engines = bridge.describe_registry()
        engines_known = True
    except EngineUnavailableError:
        engines = []
        engines_known = False
    render_stats = get_render_stats()

    from ...engines.watchdog import get_watchdog
    watchdog = get_watchdog()

    if watchdog and watchdog.is_healthy():
        backend_mode = f"Managed Subprocess (TTS Server @ {watchdog.get_port()})"
    elif watchdog and watchdog.is_circuit_open():
        backend_mode = "Offline (Subprocess Crashed)"
    else:
        backend_mode = "Managed Subprocess (Starting/Initializing)"

    lan_ip = _detect_lan_ip()

    startup_ready = bool(watchdog and watchdog.is_healthy())
    if not watchdog:
        startup_message = "Starting Audiobook Studio Services"
        startup_detail = "Waiting for the TTS watchdog to initialize."
    elif not watchdog.is_healthy():
        if watchdog.is_circuit_open():
            startup_message = "Service Unavailable"
            startup_detail = "The TTS Server failed to start multiple times and is now offline."
        else:
            startup_message = "Starting Audiobook Studio Services"
            startup_detail = "Checking TTS plugins and runtime health."
    elif not engines:
        startup_message = "Audiobook Studio is ready."
        startup_detail = "TTS runtime is ready."
    else:
        startup_message = "Audiobook Studio is ready."
        startup_detail = "All services are available."

    return {
        "chapters": [],
        "jobs": jobs,
        "settings": _redact_settings(settings),
        "engines": first_start.attach_first_start(engines),
        "paused": is_paused(),
        "version": "2.0.1",
        "system_info": {
            "backend_mode": backend_mode,
            "orchestrator": "Studio 2.0",
            "api_base_url": str(request.base_url).rstrip("/"),
            "tts_server_url": watchdog.get_url() if (watchdog and watchdog.is_healthy()) else None,
            "startup_ready": startup_ready,
            # Restarting: the empty engine list above is not the user's choice,
            # and the watchdog is bringing the engines back.
            "engines_restarting": not engines_known and not (watchdog and watchdog.is_circuit_open()),
            "startup_message": startup_message,
            "startup_detail": startup_detail,
            "local_url": f"http://127.0.0.1:{request.url.port}" if request.url.port else "http://127.0.0.1",
            "network_url": f"http://{lan_ip}:{request.url.port}" if (lan_ip and request.url.port) else None,
        },
        "runtime_services": _build_runtime_services(request),
        "narrator_ok": any(
            entry.is_dir() and entry.name == "Default"
            for entry in voices_dir.iterdir()
        ) if voices_dir.exists() else False,
        "speaker_profiles": profiles,
        "speakers": speakers,
        "projects": projects,
        "render_stats": render_stats,
    }


_HOSTNAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$")


# Settings that are plain on/off switches.
_BOOL_SETTINGS = ("safe_mode", "lan_binding_enabled", "tts_api_enabled", "ask_before_resuming_jobs")


def _clean_allowed_hosts(raw: Any) -> list:
    """Validate the extra Host names the operator allows; reject anything that is not a bare hostname."""
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail="allowed_hosts must be a list of hostnames.")
    cleaned = []
    for item in raw:
        name = str(item).strip().lower()
        if not _HOSTNAME_RE.fullmatch(name) or len(name) > 253:
            raise HTTPException(status_code=400, detail="allowed_hosts entries must be bare hostnames.")
        if name not in cleaned:
            cleaned.append(name)
    return cleaned


@router.post("/settings")
async def save_settings(
    request: Request,
    safe_mode: Optional[Any] = Form(None),
    enabled_plugins: Optional[str] = Form(None)
):
    updates = {}

    def to_bool(v):
        if isinstance(v, bool): return v
        s = str(v).lower()
        if s in ("true", "1", "on", "yes"): return True
        if s in ("false", "0", "off", "no"): return False
        return None

    # 1. Try JSON if content-type matches
    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        try:
            body = await request.json()
            if isinstance(body, dict):
                for key in _BOOL_SETTINGS:
                    if key in body:
                        val = to_bool(body[key])
                        if val is not None:
                            updates[key] = val
                if "default_engine" in body and str(body["default_engine"]).strip():
                    updates["default_engine"] = str(body["default_engine"]).strip().lower()
                if "enabled_plugins" in body and isinstance(body["enabled_plugins"], dict):
                    updates["enabled_plugins"] = body["enabled_plugins"]
                # W-PAR task 007: cap-default-1 toggle surfaced as a real setting.
                if "tts_parallel_cap" in body and body["tts_parallel_cap"] is None:
                    # null clears to automatic; the store drops an unreadable value, so the key goes
                    # under the same lock the guard holds.
                    updates["tts_parallel_cap"] = None
                elif "tts_parallel_cap" in body:
                    try:
                        updates["tts_parallel_cap"] = max(1, int(body["tts_parallel_cap"]))
                    except (TypeError, ValueError, OverflowError):
                        raise cap_guard.invalid_cap_error("tts_parallel_cap", body["tts_parallel_cap"]) from None
                if "tts_engine_caps" in body and isinstance(body["tts_engine_caps"], dict):
                    unknown_keys = _unknown_engine_cap_keys(body["tts_engine_caps"])
                    if unknown_keys:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                "tts_engine_caps contains unrecognized engine id(s): "
                                f"{', '.join(sorted(unknown_keys))}"
                            ),
                        )
                    for engine_key, raw_cap in body["tts_engine_caps"].items():
                        if raw_cap is None:
                            continue  # null clears that engine's override
                        try:
                            int(raw_cap)
                        except (TypeError, ValueError, OverflowError):
                            raise cap_guard.invalid_cap_error(f"tts_engine_caps.{engine_key}", raw_cap) from None
                    # Null clears that engine's override. Dropped here so the guard checks
                    # exactly what is stored (an emptied map means no overrides, #387 F5).
                    updates["tts_engine_caps"] = {
                        key: value for key, value in body["tts_engine_caps"].items() if value is not None
                    }
                if "allowed_hosts" in body:
                    updates["allowed_hosts"] = _clean_allowed_hosts(body["allowed_hosts"])
                # Accept secret-field updates but silently ignore round-tripped
                # redacted sentinel values so the real key is never overwritten.
                for field in _SECRET_FIELDS:
                    if field == "tts_api_key":
                        continue  # generated by Studio only (#270); never client-set
                    if field in body:
                        new_val = str(body[field])
                        if new_val != _REDACTED:
                            updates[field] = new_val
        except HTTPException:
            raise
        except Exception:
            logger.warning("Failed to parse JSON settings payload", exc_info=True)

    try:
        form = await request.form()
    except Exception:
        form = None
    if form:
        for key in _BOOL_SETTINGS:
            if key not in updates and form.get(key) is not None:
                val = to_bool(form.get(key))
                if val is not None:
                    updates[key] = val
        if "default_engine" not in updates and form.get("default_engine") is not None:
            updates["default_engine"] = str(form.get("default_engine") or "").strip().lower()
        if "enabled_plugins" not in updates and form.get("enabled_plugins") is not None:
            try:
                updates["enabled_plugins"] = json.loads(form.get("enabled_plugins"))
            except Exception:
                logger.warning("Failed to parse enabled_plugins from form")

    # 2. Try Form parameters (either from FastAPI's parsing or manual fallback)
    if "safe_mode" not in updates and safe_mode is not None:
        val = to_bool(safe_mode)
        if val is not None: updates["safe_mode"] = val

    # The LAN gate lets other devices write once LAN access is on, so this
    # check is what keeps the switch itself on the machine running Studio.
    if "lan_binding_enabled" in updates:
        client_host = request.client.host if request.client else "127.0.0.1"
        if not is_loopback_client(client_host):
            raise HTTPException(
                status_code=403,
                detail="LAN access can only be changed on the computer running Studio.",
            )

    if "tts_api_enabled" in updates and not is_loopback_client(
        request.client.host if request.client else "127.0.0.1"
    ):
        raise HTTPException(
            status_code=403,
            detail="The external API can only be changed on the computer running Studio.",
        )

    # Outside the JSON parse block above on purpose: its broad `except Exception`
    # would swallow a failure here and save anyway.
    def _check_and_save() -> None:
        with cap_guard.cap_write_lock:
            cap_guard.refuse_if_unsafe_settings(updates)

            if updates.get("tts_api_enabled"):
                # The key is stored before the switch flips, so the API is never on without one.
                ensure_tts_api_key(generate_tts_api_key)
            if updates:
                update_settings(updates)

    # Off the event loop: the lock may be held by a PUT, and the check samples memory.
    await run_in_threadpool(_check_and_save)

    return JSONResponse({"status": "ok", "settings": _redact_settings(get_settings())})


def _require_loopback(request: Request) -> None:
    host = request.client.host if request.client else "127.0.0.1"
    if not is_loopback_client(host):
        raise HTTPException(
            status_code=403,
            detail="The external API key can only be shown or changed on the computer running Studio.",
        )


@router.get("/settings/tts-api")
def get_tts_api_status():
    """Whether the external API is on and has a key (never the key itself)."""
    settings = get_settings()
    return {
        "enabled": bool(settings.get("tts_api_enabled")),
        "has_key": bool(settings.get("tts_api_key")),
    }


@router.get("/settings/tts-api/requests")
def get_tts_api_recent_requests():
    """The last requests outside apps made, newest first; memory only."""
    from ..tts_request_log import REQUEST_LOG_VERSION, recent_requests  # noqa: PLC0415

    return JSONResponse(
        {"version": REQUEST_LOG_VERSION, "requests": recent_requests()},
        headers={"Cache-Control": "no-store"},
    )


@router.get("/settings/tts-api-key")
def get_tts_api_key(request: Request):
    """Reveal the external API key (loopback only; the key is never logged)."""
    _require_loopback(request)
    # An install left on with no key (open before #270, refused now) gets one here.
    key = ensure_tts_api_key(generate_tts_api_key) if get_settings().get("tts_api_enabled") else (
        get_settings().get("tts_api_key") or ""
    )
    return JSONResponse(
        {"key": key},
        headers={"Cache-Control": "no-store"},
    )


@router.post("/settings/tts-api-key/regenerate")
def regenerate_tts_api_key(request: Request):
    """Replace the external API key; the old one stops working at once."""
    _require_loopback(request)
    key = generate_tts_api_key()
    update_settings({"tts_api_key": key})
    return JSONResponse({"key": key}, headers={"Cache-Control": "no-store"})


@router.post("/system/render-stats/reset")
def api_reset_render_stats():
    stats = reset_render_stats()
    return JSONResponse({"status": "ok", "render_stats": stats})


@router.get("/system/insights")
def api_local_insights():
    try:
        return JSONResponse(get_local_insights())
    except Exception:
        logger.warning("Failed to read local insights", exc_info=True)
        return JSONResponse({"status": "error", "message": "Insights could not be read."}, status_code=500)


@router.post("/system/tts-server/restart")
def api_restart_tts_server():
    from ...engines.watchdog import get_watchdog

    watchdog = get_watchdog()
    if watchdog is None:
        raise HTTPException(status_code=503, detail="TTS Server watchdog is not running.")
    watchdog.restart()
    return JSONResponse({"status": "ok", "message": "TTS Server restart requested."})








@router.post("/settings/default-speaker")
def set_default_speaker_settings(name: str = Form(...)):
    update_settings({"default_speaker_profile": name})
    return JSONResponse({"status": "ok"})
