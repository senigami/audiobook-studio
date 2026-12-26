import os
import atexit
import copy
import json
import logging
import re
import tempfile
import threading
import inspect
from pathlib import Path
from typing import Dict, Any, Optional
from json import JSONDecodeError

from ..core.config import USER_DATA_ROOT


SAFE_OUTPUT_FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._ -]*$")
STATE_FILE = Path(os.getenv("STATE_FILE", str(USER_DATA_ROOT / "state.json")))

logger = logging.getLogger(__name__)

# IMPORTANT: RLock prevents deadlock when a function that holds the lock calls another that also locks.
_STATE_LOCK = threading.RLock()
_JOB_LISTENERS = []
_LISTENER_SNAPSHOT_SUPPORT: dict[object, bool] = {}

# --- state.json in-memory cache (PERF-1) ---------------------------------
# state.json was previously re-read from disk and fully JSON-parsed on EVERY
# access (get_jobs on every progress broadcast, get_settings, etc.). This is a
# copy-on-write cache guarded by _STATE_LOCK:
#   * READERS call _load_state_no_lock() and get the shared cached dict back
#     (no disk read, no parse) — they MUST treat it as read-only.
#   * MUTATORS call _load_state_for_update_no_lock() (a deepcopy they own) and
#     persist via _commit_state_no_lock(). Working on a private copy preserves
#     the pre-existing safety property that a mid-mutation exception leaves the
#     committed state (disk AND cache) untouched.
# Cache validity is keyed on the file's (path, mtime_ns, size): our own commits
# refresh that signature so they don't force a re-read, while an external write
# (tests writing state.json directly) or a STATE_FILE path switch (per-test
# monkeypatch) changes the signature and triggers a reload.
_STATE_CACHE: Optional[Dict[str, Any]] = None
_STATE_CACHE_KEY: Optional[tuple] = None

# --- deferred writes for progress-only job updates (#529) -----------------
# A job update that changes only progress, ETA or active-segment fields is
# applied to the in-memory cache at once (every reader sees it) and reaches
# disk on a short debounce, so a busy render no longer rewrites the whole file
# on every tick. Any other change is written at once, and that write carries
# every pending change with it. What a crash can lose is progress fields from
# the last STATE_FLUSH_DELAY_SECONDS of a job that startup recovery resets
# anyway. _DIRTY_PATH is the file the cache is ahead of, or None.
STATE_FLUSH_DELAY_SECONDS = 0.5
_DIRTY_PATH: Optional[Path] = None
_FLUSH_TIMER: Optional[threading.Timer] = None
_ATEXIT_REGISTERED = False


def _state_file_signature(path: Path) -> tuple:
    try:
        st = os.stat(path)
        return (str(path), st.st_mtime_ns, st.st_size)
    except OSError:
        # Missing file: a distinct signature that won't match a populated cache.
        return (str(path), None, None)


def _invalidate_state_cache() -> None:
    """Drop the cached state (e.g. after an out-of-band mutation). Caller holds the lock."""
    global _STATE_CACHE, _STATE_CACHE_KEY
    _drop_pending_flush_no_lock()
    _STATE_CACHE = None
    _STATE_CACHE_KEY = None


def _drop_pending_flush_no_lock() -> None:
    """Forget a deferred write without performing it. Caller holds the lock."""
    global _DIRTY_PATH, _FLUSH_TIMER
    _DIRTY_PATH = None
    if _FLUSH_TIMER is not None:
        _FLUSH_TIMER.cancel()
        _FLUSH_TIMER = None


def get_state_file() -> Path:
    try:
        from ..db import state as state_module
        patched = getattr(state_module, "STATE_FILE", None)
        if isinstance(patched, Path):
            return patched
    except Exception:
        pass
    return STATE_FILE


def add_job_listener(callback):
    """Register a callback to be notified of job updates."""
    _cache_listener_snapshot_support(callback)
    _JOB_LISTENERS.append(callback)


def _cache_listener_snapshot_support(callback) -> bool:
    cached = _LISTENER_SNAPSHOT_SUPPORT.get(callback)
    if cached is not None:
        return bool(cached)

    attr_cached = getattr(callback, "_supports_job_snapshot", None)
    if attr_cached is not None:
        supports_snapshot = bool(attr_cached)
        _LISTENER_SNAPSHOT_SUPPORT[callback] = supports_snapshot
        return supports_snapshot
    try:
        listener_signature = inspect.signature(callback)
        supports_snapshot = len(listener_signature.parameters) >= 3
    except (TypeError, ValueError):
        supports_snapshot = False
    try:
        setattr(callback, "_supports_job_snapshot", supports_snapshot)
    except (AttributeError, TypeError):
        pass
    _LISTENER_SNAPSHOT_SUPPORT[callback] = supports_snapshot
    return supports_snapshot


def _atomic_write_text(path: Path, text: str) -> None:
    """Write ``text`` to ``path`` so a crash leaves either the old or the new file.

    The temp file has a unique name, so two writers never share one, and it is
    flushed to disk before the rename: without the fsync a crash right after
    the rename could leave an empty state.json (#531).
    """
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        # mkstemp makes the file owner-only; keep the mode the file had (or the
        # usual 0644 less the umask for a new one).
        try:
            mode = os.stat(path).st_mode & 0o777
        except OSError:
            umask = os.umask(0)
            os.umask(umask)
            mode = 0o644 & ~umask
        os.chmod(tmp_name, mode)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _default_state_minimal() -> Dict[str, Any]:
    # We'll re-export the real _default_state in state_settings.py
    # but this minimal version is needed if load fails before settings is ready.
    # We use a literal fallback here to avoid circular imports during minimal boot.
    return {
        "jobs": {},
        "settings": {
            "safe_mode": True,
            "default_engine": "",
            "enabled_plugins": {},
        },
    }


def _prime_cache_no_lock(state: Dict[str, Any], state_file: Path) -> Dict[str, Any]:
    """Store `state` as the cache and key it to the file's current signature.

    Called after we have (re)read or (re)written `state_file`, so the recorded
    signature matches what is on disk and our own write does not look external.
    """
    global _STATE_CACHE, _STATE_CACHE_KEY
    _STATE_CACHE = state
    _STATE_CACHE_KEY = _state_file_signature(state_file)
    return state


def _load_state_no_lock() -> Dict[str, Any]:
    """Return the current state for READ-ONLY use. Assumes caller holds _STATE_LOCK.

    Returns the shared cached dict when the on-disk file is unchanged since it
    was cached. Callers MUST NOT mutate the result — mutators use
    _load_state_for_update_no_lock() + _commit_state_no_lock() instead.
    """
    state_file = get_state_file()

    if _STATE_CACHE is not None and _STATE_CACHE_KEY == _state_file_signature(state_file):
        return _STATE_CACHE

    if _DIRTY_PATH is not None:
        # The file changed under a cache that was ahead of it (a test writing
        # state.json directly, or a STATE_FILE switch). The file wins.
        logger.debug("state.json changed on disk with a deferred write pending; using the file")
        _drop_pending_flush_no_lock()

    if not state_file.exists():
        state = _default_state_minimal()
        _atomic_write_text(state_file, json.dumps(state, indent=2))
        return _prime_cache_no_lock(state, state_file)

    raw = state_file.read_text(encoding="utf-8", errors="replace").strip()
    if not raw:
        # An empty file holds no settings to keep. Say so: starting from
        # defaults resets every setting, which the user will notice (#531).
        logger.warning("State file %s is empty; starting from default settings", state_file)
        state = _default_state_minimal()
        _atomic_write_text(state_file, json.dumps(state, indent=2))
        return _prime_cache_no_lock(state, state_file)

    try:
        state = json.loads(raw)
        return _prime_cache_no_lock(state, state_file)
    except JSONDecodeError:
        # Backup corrupt file and reset
        backup = state_file.with_name("state.json.corrupt")
        try:
            os.replace(state_file, backup)
        except Exception:
            logger.warning("Failed to back up corrupt state file %s", state_file, exc_info=True)
        state = _default_state_minimal()
        _atomic_write_text(state_file, json.dumps(state, indent=2))
        return _prime_cache_no_lock(state, state_file)


def _load_state_for_update_no_lock(job_id: Optional[str] = None) -> Dict[str, Any]:
    """Return a private, mutable copy of the state for a read-modify-write.

    Working on a copy (not the cached object) means a mutator that raises
    part-way through leaves the committed state — disk and cache — untouched,
    preserving the pre-cache safety guarantee. Assumes caller holds _STATE_LOCK.

    With ``job_id`` the copy is scoped to that one job (#529): the top-level
    dict and the ``jobs`` map are new, that job's record is a deep copy, and
    every other value is shared with the cache. The caller may then change
    only that job's record or replace entries of ``jobs``.
    """
    current = _load_state_no_lock()
    if job_id is None:
        return copy.deepcopy(current)
    state = dict(current)
    jobs = dict(current.get("jobs") or {})
    if job_id in jobs:
        jobs[job_id] = copy.deepcopy(jobs[job_id])
    state["jobs"] = jobs
    return state


def _commit_state_no_lock(state: Dict[str, Any], *, defer_write: bool = False) -> None:
    """Adopt `state` as the cache and persist it. Assumes caller holds _STATE_LOCK.

    This is the single write chokepoint: every state.json mutation goes through
    here so the in-memory cache stays coherent with disk.

    ``defer_write=True`` (progress-only job updates, #529) adopts the state at
    once and leaves the disk write to a short debounce. A normal commit writes
    at once and so also carries any deferred change.
    """
    global _STATE_CACHE, _DIRTY_PATH
    state_file = get_state_file()
    if defer_write and _STATE_CACHE_KEY is not None and _STATE_CACHE_KEY[0] == str(state_file):
        # The cache key stays the signature of the file as last written, so
        # readers keep using the cache rather than re-reading the older file.
        _STATE_CACHE = state
        _DIRTY_PATH = state_file
        _schedule_flush_no_lock()
        return
    _atomic_write_text(state_file, json.dumps(state, indent=2))
    _drop_pending_flush_no_lock()
    _prime_cache_no_lock(state, state_file)


def _schedule_flush_no_lock() -> None:
    """Start the debounce timer if none is pending. Caller holds the lock.

    The timer starts on the first deferred write, never at import.
    """
    global _FLUSH_TIMER, _ATEXIT_REGISTERED
    if not _ATEXIT_REGISTERED:
        atexit.register(flush_state)
        _ATEXIT_REGISTERED = True
    if _FLUSH_TIMER is not None:
        return
    timer = threading.Timer(STATE_FLUSH_DELAY_SECONDS, flush_state)
    timer.daemon = True
    timer.name = "state-json-flush"
    _FLUSH_TIMER = timer
    timer.start()


def flush_state() -> None:
    """Write a deferred state change to disk now. Safe to call at any time."""
    global _FLUSH_TIMER, _DIRTY_PATH
    with _STATE_LOCK:
        _FLUSH_TIMER = None
        dirty_path = _DIRTY_PATH
        if dirty_path is None or _STATE_CACHE is None:
            return
        if _STATE_CACHE_KEY is None or _STATE_CACHE_KEY[0] != str(dirty_path):
            _DIRTY_PATH = None
            return
        _DIRTY_PATH = None
        try:
            _atomic_write_text(dirty_path, json.dumps(_STATE_CACHE, indent=2))
        except OSError:
            logger.warning("Deferred state.json write to %s failed", dirty_path, exc_info=True)
            return
        _prime_cache_no_lock(_STATE_CACHE, dirty_path)


def load_state() -> Dict[str, Any]:
    # Public accessor: hand back a private copy so external callers can neither
    # observe nor corrupt the shared cache (this is not on the hot path).
    with _STATE_LOCK:
        return copy.deepcopy(_load_state_no_lock())


def save_state(state: Dict[str, Any]) -> None:
    with _STATE_LOCK:
        _commit_state_no_lock(state)
