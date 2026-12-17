"""Stock voices route: the voices an engine offers for Voice Lab's picker.

Only engines that declare the ``stock_voices`` feature answer; the TTS Server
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

# Listing voices is a remote call per page; Voice Lab asks each time a picker
# opens, so a short cache keeps that quick without going stale for long.
_CACHE_SECONDS = 60.0
_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_cache_lock = threading.Lock()

NOT_OFFERED = "This engine does not offer stock voices."
UNAVAILABLE = "The engine could not list its voices. Check its settings on the Engines page."


def clear_voice_cache(engine_id: str | None = None) -> None:
    """Forget cached voices for one engine (its key may have changed) or for all."""
    with _cache_lock:
        if engine_id is None:
            _cache.clear()
        else:
            _cache.pop(engine_id, None)


def _error(message: str, status_code: int) -> JSONResponse:
    return JSONResponse({"status": "error", "message": message}, status_code=status_code)


@router.get("/{engine_id}/voices")
def list_engine_voices(engine_id: str, refresh: bool = False):
    """List the engine's own voices: id, name, labels, preview_url, category."""
    if err := _check_engine_id(engine_id):
        return err

    if not refresh:
        with _cache_lock:
            hit = _cache.get(engine_id)
        if hit and time.monotonic() - hit[0] < _CACHE_SECONDS:
            return hit[1]

    from ...engines.errors import EngineUnavailableError
    from ...engines.tts_client import TtsServerError, TtsServerResponseError

    try:
        payload = create_voice_bridge().list_engine_voices(engine_id)
    except EngineUnavailableError:
        logger.warning("TTS Server unavailable while listing voices for %r", engine_id, exc_info=True)
        return _error("TTS Server is unavailable", 503)
    except TtsServerResponseError as exc:
        if exc.status_code == 404:
            return _error(NOT_OFFERED, 404)
        logger.warning("Listing voices failed for %r (correlation %s)", engine_id, exc.correlation_id)
        return _error(UNAVAILABLE, 502)
    except TtsServerError:
        logger.warning("TTS Server error listing voices for %r", engine_id, exc_info=True)
        return _error("TTS Server is unavailable", 503)

    with _cache_lock:
        _cache[engine_id] = (time.monotonic(), payload)
    return payload
