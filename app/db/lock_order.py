"""The database lock and the job state lock, and the one order between them.

The state lock comes first. A job update holds it and then writes the database,
so a thread that holds only the database lock and asks for the state lock can
deadlock the server. Settings, job and engine-registry reads all take the state
lock, so read them before taking the database lock.
"""
from __future__ import annotations

import logging
import sys
import threading

logger = logging.getLogger(__name__)


class LockOrderError(BaseException):
    """The state lock was asked for while holding only the database lock.

    Not an ``Exception``: broad handlers around settings and engine lookups
    would otherwise swallow it and the test would pass.
    """


class OrderedRLock:
    """A re-entrant lock that refuses to be taken after ``must_precede``."""

    def __init__(self, must_precede: "OrderedRLock | None" = None):
        self._lock = threading.RLock()
        self._local = threading.local()
        self._must_precede = must_precede

    def held_by_current_thread(self) -> bool:
        return getattr(self._local, "depth", 0) > 0

    def acquire(self, blocking: bool = True, timeout: float = -1) -> bool:
        later = self._must_precede
        if later is not None and later.held_by_current_thread() and not self.held_by_current_thread():
            _report_inversion()
        acquired = self._lock.acquire(blocking, timeout)
        if acquired:
            self._local.depth = getattr(self._local, "depth", 0) + 1
        return acquired

    def release(self) -> None:
        self._lock.release()
        self._local.depth -= 1

    def __enter__(self) -> bool:
        return self.acquire()

    def __exit__(self, *_exc) -> None:
        self.release()


_reported_sites: set[tuple[str, int]] = set()


def _report_inversion() -> None:
    """Raise under tests; in production warn once for each calling line."""
    from .core import _running_under_test

    frame = sys._getframe(1)
    while frame.f_back is not None and frame.f_code.co_filename == __file__:
        frame = frame.f_back
    site = (frame.f_code.co_filename, frame.f_lineno)
    message = f"Lock order inverted at {site[0]}:{site[1]}: state lock requested while holding the database lock"
    if _running_under_test():
        raise LockOrderError(message)
    if site not in _reported_sites:
        _reported_sites.add(site)
        logger.warning(message, stack_info=True)


db_lock = OrderedRLock()
state_lock = OrderedRLock(must_precede=db_lock)
