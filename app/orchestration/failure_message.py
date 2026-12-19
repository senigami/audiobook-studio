"""One chokepoint that turns an exception into a client-safe job message.

Job messages reach the UI and websocket frames, so they never carry an exception
class name, exception text, URL or path (security.md, Status Payload Rule). The
full detail is logged once under the same correlation id.
"""

from __future__ import annotations

import logging
import uuid

logger = logging.getLogger(__name__)

_GENERIC_MESSAGE = "The task failed unexpectedly."


def _coded_in_chain(exc: BaseException) -> BaseException | None:
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if getattr(current, "error_code", None) and getattr(current, "correlation_id", None):
            return current
        current = current.__cause__ or current.__context__
    return None


def failure_message(exc: BaseException, *, where: str, generic: str = _GENERIC_MESSAGE) -> str:
    """Return the fixed, client-safe message for ``exc`` and log the real one once.

    A TTS Server failure carries the server's own code and correlation id, which
    are reused so the job message ties back to the server log. Anything else gets
    ``generic`` and a fresh id.
    """
    coded = _coded_in_chain(exc)
    if coded is not None:
        code = str(coded.error_code)
        correlation_id = str(coded.correlation_id)
        server_message = str(getattr(coded, "server_message", "") or "") or generic
        message = f"{server_message} ({code}, ref {correlation_id})"
    else:
        correlation_id = uuid.uuid4().hex[:12]
        message = f"{generic} (ref {correlation_id})"
    logger.error(
        "%s [correlation_id=%s]: %s: %s",
        where,
        correlation_id,
        type(exc).__name__,
        exc,
        exc_info=(type(exc), exc, exc.__traceback__),
    )
    return message
