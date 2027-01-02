"""Logging a failed engine call that may have carried a key.

A vendor's error text can repeat the account or its key, so only the exception's
type, the HTTP status and a correlation id are logged, never the text or a traceback.
"""

from __future__ import annotations

import logging
import uuid


def _http_status(exc: Exception) -> int | None:
    """The status code a vendor's HTTP error carries, when it carries one."""
    for source in (exc, getattr(exc, "response", None)):
        status = getattr(source, "status_code", None)
        if isinstance(status, int):
            return status
    return None


def log_vendor_failure(logger: logging.Logger, action: str, engine_id: str, exc: Exception) -> str:
    """Log the failure of ``action`` and return its correlation id."""
    correlation_id = uuid.uuid4().hex[:12]
    logger.error(
        "%s failed for engine %s: %s, HTTP status %s [correlation_id=%s]",
        action, engine_id, type(exc).__name__, _http_status(exc), correlation_id,
    )
    return correlation_id
