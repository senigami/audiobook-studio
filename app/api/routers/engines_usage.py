"""Account usage route: how much of a cloud engine's allowance is left.

Asked only when the Engines page opens or Refresh is pressed; nothing polls.
Only engines that declare the ``account_usage`` feature answer; the TTS Server
enforces that, so nothing here branches on an engine id.
"""
import logging
import threading
import time
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from ...engines.bridge import create_voice_bridge
from .engines_shared import _check_engine_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/engines", tags=["engines"])

# A page refresh must not become a vendor call each time.
_CACHE_SECONDS = 60.0
_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_cache_lock = threading.Lock()
# Bumped when an engine's cache is cleared, so a lookup that began with the old
# key cannot store its answer afterwards.
_generation: dict[str, int] = {}

NOT_OFFERED = "This engine does not report account usage."
UNAVAILABLE = "Could not check the allowance."


def clear_usage_cache(engine_id: str | None = None) -> None:
    """Forget cached usage for one engine (its key may have changed) or for all."""
    with _cache_lock:
        if engine_id is None:
            _cache.clear()
            for key in list(_generation):
                _generation[key] += 1
        else:
            _cache.pop(engine_id, None)
            _generation[engine_id] = _generation.get(engine_id, 0) + 1


def _error(message: str, status_code: int) -> JSONResponse:
    return JSONResponse({"status": "error", "message": message}, status_code=status_code)


@router.get("/{engine_id}/usage")
def get_engine_usage(engine_id: str, refresh: bool = False):
    """``{engine_id, usage}``; ``usage`` is null when the engine has nothing to report."""
    if err := _check_engine_id(engine_id):
        return err

    if not refresh:
        with _cache_lock:
            hit = _cache.get(engine_id)
        if hit and time.monotonic() - hit[0] < _CACHE_SECONDS:
            return hit[1]

    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError, TtsServerResponseError

    with _cache_lock:
        started = _generation.get(engine_id, 0)
    try:
        payload = create_voice_bridge().engine_account_usage(engine_id)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable while reading usage for %r", engine_id, exc_info=True)
        return _error(UNAVAILABLE, 503)
    except TtsServerResponseError as exc:
        if exc.status_code == 404:
            return _error(NOT_OFFERED, 404)
        logger.warning("Reading usage failed for %r (correlation %s)", engine_id, exc.correlation_id)
        return _error(UNAVAILABLE, 502)
    except TtsServerError:
        logger.warning("TTS Server error reading usage for %r", engine_id, exc_info=True)
        return _error(UNAVAILABLE, 503)

    usage = payload.get("usage") if isinstance(payload, dict) else None
    answer = {"engine_id": engine_id, "usage": usage if isinstance(usage, dict) else None}
    with _cache_lock:
        if _generation.get(engine_id, 0) == started:
            _cache[engine_id] = (time.monotonic(), answer)
    return answer
