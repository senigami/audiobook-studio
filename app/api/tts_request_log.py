"""The last requests outside apps made, kept in memory only.

Each entry holds when, who, what route, the answer and how long it took. It
never holds the text sent, the query string or the key, and it is gone when
Studio stops.
"""

from __future__ import annotations

import re
import threading
import time
from collections import deque
from typing import Any

REQUEST_LOG_VERSION = 1
MAX_RECENT_REQUESTS = 50
STATUS_CHECK_HEADER = "x-studio-status-check"
_STATUS_CHECK_APP = "Studio status check"
_UNKNOWN_APP = "Unknown app"
_MAX_APP_LENGTH = 60
MAX_PATH_LENGTH = 200
_MAX_METHOD_LENGTH = 16
_UNSAFE = re.compile(r"[^\x20-\x7e]")

_lock = threading.Lock()
_recent: deque[dict[str, Any]] = deque(maxlen=MAX_RECENT_REQUESTS)


def app_label(user_agent: str | None, *, status_check: bool = False) -> str:
    """The calling app's own name for itself: the first product in its User-Agent."""
    if status_check:
        return _STATUS_CHECK_APP
    product = _UNSAFE.sub("", (user_agent or "").strip()).split(" ", 1)[0]
    return product[:_MAX_APP_LENGTH] or _UNKNOWN_APP


def result_for_status(status: int) -> str:
    if status < 400:
        return "ok"
    if status == 401:
        return "wrong_key"
    if status == 403:
        return "refused"
    if status == 429:
        return "rate_limited"
    if status < 500:
        return "bad_request"
    return "failed"


def record_request(*, app: str, client: str, method: str, path: str, status: int, duration_ms: float, at: float | None = None) -> None:
    entry = {
        "at": time.time() if at is None else at,
        "app": app,
        "client": str(client)[:_MAX_APP_LENGTH],
        "method": _UNSAFE.sub("", str(method))[:_MAX_METHOD_LENGTH],
        "path": _UNSAFE.sub("", str(path))[:MAX_PATH_LENGTH],
        "status": int(status),
        "result": result_for_status(int(status)),
        "duration_ms": max(0, int(round(duration_ms))),
    }
    with _lock:
        _recent.append(entry)


def recent_requests() -> list[dict[str, Any]]:
    """Newest first."""
    with _lock:
        return [dict(entry) for entry in reversed(_recent)]


def clear_recent_requests() -> None:
    with _lock:
        _recent.clear()
