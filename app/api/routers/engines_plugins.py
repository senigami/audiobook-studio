"""Plugin install/import/staging management routes.

Split out of the former monolithic ``engines.py`` (Task 003 — API router
split).
"""
import logging
import os
from fastapi import APIRouter, File, UploadFile
from fastapi.responses import JSONResponse
from ...db.state import get_jobs
from ...engines.bridge import create_voice_bridge
from .engines_shared import GithubPreviewRequest, UpdateCheckRequest, _check_engine_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/engines", tags=["engines"])

# Same ceiling as ``app.tts_server.plugin_staging.MAX_PLUGIN_UPLOAD_BYTES``, kept
# as a separate constant because ``app.api`` must not import the TTS server's
# in-process runtime (it lives in a different process, behind the HTTP bridge).
# ``test_studio_and_server_upload_ceilings_agree`` pins the two together.
# These are the LAN-reachable routes, so capping only the server side would leave
# the surface an attacker actually reaches reading a whole body into this
# process's memory before the bridge ever forwards it (issue #219a).
MAX_PLUGIN_UPLOAD_BYTES = 200 * 1024 * 1024  # 200 MB


# Parked or queued jobs hold no engine, so a backlog must not block a refresh.
_BUSY_JOB_STATUSES = frozenset(
    {"preparing", "running", "finalizing", "cancelling"}
)
_REFRESH_BUSY_MESSAGE = (
    "Plugins can't be refreshed while a render is in progress. "
    "Try again when the queue is idle."
)
_REFRESH_REFUSED_MESSAGE = "An engine is rendering or being updated. Try again when it has finished."


# Kept equal to ``app.tts_server.plugin_staging`` by a test, for the reason above.
_UPDATE_SERVER_MESSAGES = frozenset(
    {
        "A render is in progress. Update when it has finished.",
        "The update failed, so the version you had was put back.",
        "The update failed and the version you had could not be put back. Restart Studio; "
        "if the engine is still missing, add it again. Your settings and keys are kept.",
        "This update needs new packages, so it can't be installed from here. "
        "Uninstall the engine and add it again to review them. Your settings and keys are kept.",
    }
)


async def _read_capped_upload(file: UploadFile) -> bytes | None:
    """Read an upload capped at ``MAX_PLUGIN_UPLOAD_BYTES``.

    Returns ``None`` when the cap is exceeded, so the caller can answer 413.
    Reads one byte past the cap rather than reading everything and measuring
    afterward.
    """
    content = await file.read(MAX_PLUGIN_UPLOAD_BYTES + 1)
    if len(content) > MAX_PLUGIN_UPLOAD_BYTES:
        return None
    return content


def _forget_cached_manifests() -> None:
    """The install runs in the TTS Server process; this process caches manifests and must drop them."""
    from ...engines.behavior import clear_manifest_caches
    clear_manifest_caches()


@router.post("/refresh")
def refresh_plugins():
    """Trigger a plugin re-scan (TTS Server path only).

    Refused with 409 while any job is active: the re-scan shuts the loaded
    engines down, which would kill a render in progress.
    """
    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerResponseError
    if any(getattr(job, "status", None) in _BUSY_JOB_STATUSES for job in get_jobs().values()):
        return JSONResponse({"status": "error", "message": _REFRESH_BUSY_MESSAGE}, status_code=409)
    bridge = create_voice_bridge()
    try:
        result = bridge.refresh_plugins()
        _forget_cached_manifests()
        return JSONResponse(result)
    except TtsServerResponseError as exc:
        if exc.status_code == 409:
            return JSONResponse({"status": "error", "message": _REFRESH_REFUSED_MESSAGE}, status_code=409)
        logger.exception("Plugin refresh failed")
        return JSONResponse({"status": "error", "message": "Failed to refresh plugins"}, status_code=500)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable while refreshing plugins", exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except Exception:
        logger.exception("Plugin refresh failed")
        return JSONResponse({"status": "error", "message": "Failed to refresh plugins"}, status_code=500)


_UPDATE_BUSY_MESSAGE = "Plugins can't be updated while a render is in progress. Try again when the queue is idle."


def _update_status_response(bridge):
    """The update list for the engines installed now; 503 when the TTS Server cannot say which those are."""
    from ...engines import plugin_updates
    from ...engines.errors import EngineUnavailableError
    from ...engines.official_registry import RegistryError
    try:
        return plugin_updates.update_status(bridge.describe_registry())
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable while listing plugin updates", exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except RegistryError:
        logger.exception("Official plugin registry is invalid")
        return JSONResponse({"status": "error", "message": "Plugin registry is unavailable"}, status_code=500)


@router.get("/updates")
def list_plugin_updates():
    """Installed plugins with a newer reviewed version. Never downloads anything."""
    return _update_status_response(create_voice_bridge())


@router.post("/updates/check")
def check_plugin_updates(body: UpdateCheckRequest):
    """Download the released plugin list when a day has passed since the last try, or now when ``force``."""
    from ...engines import plugin_updates
    downloaded = plugin_updates.check_for_updates(force=body.force)
    response = _update_status_response(create_voice_bridge())
    if isinstance(response, dict):
        response["downloaded"] = downloaded
    return response


@router.post("/{engine_id}/update")
def update_engine_plugin(engine_id: str):
    """Update an installed plugin to its newer reviewed version.

    Refused with 409 while any job is active. Settings, keys and voices are
    kept, and the old version is put back when the new one does not load.
    """
    if err := _check_engine_id(engine_id):
        return err
    bridge = create_voice_bridge()
    # The hold comes first: the clone takes seconds, and a render queued during
    # it could sit between two lines when the server looks, and lose the rest.
    with bridge.hold_for_update(engine_id):
        if any(getattr(job, "status", None) in _BUSY_JOB_STATUSES for job in get_jobs().values()):
            return JSONResponse({"status": "error", "message": _UPDATE_BUSY_MESSAGE}, status_code=409)
        return _run_plugin_update(bridge, engine_id)


def _run_plugin_update(bridge, engine_id: str):
    from ...engines import plugin_updates
    from ...engines.errors import EngineUnavailableError
    from ...engines.official_registry import RegistryError
    from ...engines.tts_client import TtsServerResponseError
    try:
        entry = plugin_updates.update_source(engine_id, bridge.describe_registry())
        if entry is None:
            return JSONResponse({"status": "error", "message": "This engine has no update."}, status_code=404)
        result = bridge.update_plugin(engine_id, entry["repo_url"], entry["commit"], entry["version"])
        _forget_cached_manifests()
        from .engines_voices import clear_voice_cache
        clear_voice_cache(engine_id)
        from .engines_usage import clear_usage_cache
        clear_usage_cache(engine_id)
        return result
    except RegistryError:
        logger.exception("Official plugin registry is invalid")
        return JSONResponse({"status": "error", "message": "Plugin registry is unavailable"}, status_code=500)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable while updating %r", engine_id, exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except TtsServerResponseError as exc:
        logger.warning("TTS Server refused the update of %r: %s", engine_id, exc)
        # The server's own words for a refusal or a rollback are written for the user.
        if exc.status_code in {409, 500} and exc.detail in _UPDATE_SERVER_MESSAGES:
            return JSONResponse({"status": "error", "message": exc.detail}, status_code=exc.status_code)
        return JSONResponse({"status": "error", "message": "The update could not be installed."}, status_code=500)
    except Exception:
        logger.exception("Plugin update failed for %r", engine_id)
        return JSONResponse({"status": "error", "message": "The update could not be installed."}, status_code=500)


@router.post("/{engine_id}/install")
def install_engine_dependencies(engine_id: str):
    """Trigger dependency installation for an engine."""
    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError
    bridge = create_voice_bridge()
    try:
        return bridge.install_dependencies(engine_id)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable while installing deps for %r", engine_id, exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except TtsServerError:
        logger.exception("TTS Server error installing deps for %r", engine_id)
        return JSONResponse({"status": "error", "message": "Failed to install engine dependencies"}, status_code=500)
    except Exception:
        logger.exception("Engine dependency installation failed for %r", engine_id)
        return JSONResponse(
            {
                "status": "error",
                "message": "Failed to install engine dependencies",
            },
            status_code=500,
        )


@router.post("/import")
async def import_engine_plugin(file: UploadFile = File(...)):
    """Import an engine plugin from a .zip file."""
    from ...engines.tts_client import TtsServerError
    if not file.filename or not file.filename.lower().endswith(".zip"):
        return JSONResponse({"status": "error", "message": "Only .zip files are supported."}, status_code=400)

    # Filename safety: must be a plain basename with no path separators.
    safe_name = os.path.basename(file.filename)
    if safe_name != file.filename:
        return JSONResponse({"status": "error", "message": "Invalid filename"}, status_code=400)

    bridge = create_voice_bridge()
    try:
        content = await _read_capped_upload(file)
        if content is None:
            return JSONResponse(
                {"status": "error", "message": "Plugin upload exceeds the maximum allowed size."},
                status_code=413,
            )
        result = bridge.import_plugin(content, safe_name)
        _forget_cached_manifests()
        return result
    except TtsServerError:
        logger.exception("TTS Server error during plugin import")
        return JSONResponse({"status": "error", "message": "Plugin import failed"}, status_code=500)
    except Exception:
        logger.exception("Plugin import failed")
        return JSONResponse({"status": "error", "message": "Plugin import failed"}, status_code=500)


@router.post("/preview")
async def preview_engine_plugin(file: UploadFile = File(...)):
    """Stage a plugin zip and return manifest metadata without installing.

    Returns ``{ok, engine_id, display_name, version, requirements, staging_token}``.
    Call ``POST /plugins/confirm/{token}`` to complete the install or
    ``DELETE /plugins/staging/{token}`` to cancel.
    """
    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError

    if not file.filename or not file.filename.lower().endswith(".zip"):
        return JSONResponse({"status": "error", "message": "Only .zip files are supported."}, status_code=400)

    safe_name = os.path.basename(file.filename)
    if safe_name != file.filename:
        return JSONResponse({"status": "error", "message": "Invalid filename"}, status_code=400)

    bridge = create_voice_bridge()
    try:
        content = await _read_capped_upload(file)
        if content is None:
            return JSONResponse(
                {"status": "error", "message": "Plugin upload exceeds the maximum allowed size."},
                status_code=413,
            )
        return bridge.preview_plugin(content, safe_name)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable during plugin preview", exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except TtsServerError:
        logger.exception("TTS Server error during plugin preview")
        return JSONResponse({"status": "error", "message": "Plugin preview failed"}, status_code=500)
    except Exception:
        logger.exception("Plugin preview failed")
        return JSONResponse({"status": "error", "message": "Plugin preview failed"}, status_code=500)


@router.post("/preview_github")
def preview_github_plugin(body: GithubPreviewRequest):
    """Stage a GitHub plugin repo and return manifest metadata without installing.

    Returns ``{ok, engine_id, display_name, version, requirements, staging_token, official}``;
    ``official`` is true only when the TTS Server reports it staged the registry's pinned commit.
    """
    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError, TtsServerResponseError

    from ...engines.official_registry import pinned_commit_for

    bridge = create_voice_bridge()
    # An official repo installs at the commit the registry pins; anything else
    # is a community install and follows the repo as before.
    commit = pinned_commit_for(body.git_url)
    try:
        if commit is None:
            result = bridge.preview_github_plugin(body.git_url)
        else:
            result = bridge.preview_github_plugin(body.git_url, commit=commit)
        # The consent dialog tells the user whether this is a pinned official install.
        # Trust the server's report of what it staged: an older TTS Server ignores the pin.
        if isinstance(result, dict):
            return {**result, "official": commit is not None and result.get("commit") == commit}
        return result
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable during GitHub plugin preview", exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except TtsServerResponseError as exc:
        logger.warning("TTS Server rejected GitHub plugin preview: %s", exc)
        if exc.status_code in {400, 408, 409}:
            return JSONResponse(
                {"status": "error", "message": "GitHub plugin preview failed validation"},
                status_code=exc.status_code,
            )
        return JSONResponse({"status": "error", "message": "GitHub Plugin preview failed"}, status_code=500)
    except TtsServerError:
        logger.exception("TTS Server error during GitHub plugin preview")
        return JSONResponse({"status": "error", "message": "GitHub Plugin preview failed"}, status_code=500)
    except Exception:
        logger.exception("GitHub Plugin preview failed")
        return JSONResponse({"status": "error", "message": "GitHub Plugin preview failed"}, status_code=500)


@router.post("/confirm/{token}")
def confirm_engine_plugin(token: str):
    """Complete a staged plugin import identified by staging_token."""
    import re
    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError

    if not re.fullmatch(r"[0-9a-f]{32}", token):
        return JSONResponse({"status": "error", "message": "Invalid staging token"}, status_code=400)

    bridge = create_voice_bridge()
    try:
        result = bridge.confirm_plugin_import(token)
        _forget_cached_manifests()
        return result
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable during plugin confirm", exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except TtsServerError:
        logger.exception("TTS Server error during plugin confirm")
        return JSONResponse({"status": "error", "message": "Plugin install failed"}, status_code=500)
    except Exception:
        logger.exception("Plugin confirm failed")
        return JSONResponse({"status": "error", "message": "Plugin install failed"}, status_code=500)


@router.delete("/staging/{token}")
def cancel_engine_plugin_staging(token: str):
    """Cancel and clean up a staged plugin import."""
    import re
    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError

    if not re.fullmatch(r"[0-9a-f]{32}", token):
        return JSONResponse({"status": "error", "message": "Invalid staging token"}, status_code=400)

    bridge = create_voice_bridge()
    try:
        return bridge.cancel_plugin_staging(token)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable during plugin staging cancel", exc_info=True)
        return JSONResponse({"status": "error", "message": "TTS Server is unavailable"}, status_code=503)
    except TtsServerError:
        logger.exception("TTS Server error during staging cancel")
        return JSONResponse({"status": "error", "message": "Failed to cancel staging"}, status_code=500)
    except Exception:
        logger.exception("Plugin staging cancel failed")
        return JSONResponse({"status": "error", "message": "Failed to cancel staging"}, status_code=500)
