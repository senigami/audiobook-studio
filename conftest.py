import os
import sys
import hashlib
import tempfile
import atexit
import signal
import faulthandler
import shutil
from pathlib import Path

import psutil
import pytest

faulthandler.enable()

try:
    import fcntl
except ImportError:  # pragma: no cover
    fcntl = None

pytest_plugins = ["tests.api.api_voices_fixtures"]

# 1. Create a session-wide temp directory for storage isolation
_temp_dir = tempfile.TemporaryDirectory()
atexit.register(_temp_dir.cleanup)
SESSION_TEMP = Path(_temp_dir.name)

os.environ["AUDIOBOOK_BASE_DIR"] = str(SESSION_TEMP)
REAL_ROOT = Path(__file__).resolve().parent
os.environ["PLUGINS_DIR"] = str(REAL_ROOT / "tts_engines")
os.environ["APP_TEST_MODE"] = "1"
os.environ.setdefault("XTTS_WARM_WORKER_DISABLED", "1")  # prevent warm-worker subprocess in unit tests
os.environ["DB_PATH"] = str(SESSION_TEMP / "test_audiobook_studio.db")
os.environ["STUDIO_DB_PATH"] = str(SESSION_TEMP / "test_studio.db")
os.environ["STATE_FILE"] = str(SESSION_TEMP / "test_state.json")

# Session-default DB env. Several test fixtures repoint these env vars (and even
# reload app.db.core) to per-test temp databases without restoring them, which
# made render-history / DB assertions order-dependent. The autouse fixture below
# resets these to the session defaults before every test; per-test fixtures that
# need their own DB still override afterward (they run after the autouse fixture).
_SESSION_DB_ENV = {
    "DB_PATH": os.environ["DB_PATH"],
    "STUDIO_DB_PATH": os.environ["STUDIO_DB_PATH"],
    "STATE_FILE": os.environ["STATE_FILE"],
}
os.environ["REPORT_DIR"] = str(SESSION_TEMP / "reports")
os.environ["VOICES_DIR"] = str(SESSION_TEMP / "voices")
os.environ["LEGACY_COVER_DIR"] = str(SESSION_TEMP / "legacy-covers")
os.environ["PROJECTS_DIR"] = str(SESSION_TEMP / "projects")

# Ensure all directories exist
for d in ["reports", "voices", "legacy-covers", "projects"]:
    (SESSION_TEMP / d).mkdir(parents=True, exist_ok=True)

# 2. NOW import modules that rely on these env vars
from app.db import init_db  # noqa: E402
from app.db.state import clear_all_jobs  # noqa: E402
from app.orchestration.scheduler.resources import (  # noqa: E402
    set_paused, get_gpu_gate, get_exclusive_gate,
    _global_cap_gate as _resources_global_cap_gate,
    _engine_semaphores as _resources_engine_semaphores,
)
from app.engines.proc_utils import terminate_all_subprocesses  # noqa: E402


_TEST_TIMEOUT_SECONDS = int(os.environ.get("PYTEST_TEST_TIMEOUT_SECONDS", "15"))
_DEFAULT_TEST_TIMEOUT_SECONDS = _TEST_TIMEOUT_SECONDS
_PYTEST_LOCK_FILE = None


from tests import fixed_tmp_guard  # noqa: E402

fixed_tmp_guard.install()


@pytest.fixture(autouse=True)
def no_fixed_tmp_writes():
    """Fail a test that wrote to a fixed /tmp path; use tmp_path instead."""
    writes = fixed_tmp_guard.fixed_tmp_writes
    if writes:
        found = sorted(set(writes))
        writes.clear()
        pytest.fail(
            "Something wrote to a fixed path under /tmp outside a test (collection, import "
            f"or a wider-scoped fixture); use tmp_path: {found}",
            pytrace=False,
        )
    yield
    if writes:
        found = sorted(set(writes))
        writes.clear()
        pytest.fail(
            "Test wrote to a fixed path under /tmp, which collides across checkouts; "
            f"use tmp_path: {found}",
            pytrace=False,
        )


def pytest_ignore_collect(collection_path, config):
    """Skip the tests of engines installed locally from the Engines page."""
    from tests.engines.bundled_engines import ENGINES_ROOT, bundled_engine_names

    if collection_path.parent == ENGINES_ROOT and collection_path.name.startswith("tts_"):
        if collection_path.name not in bundled_engine_names():
            return True
    return None


@pytest.fixture
def isolated_storage(tmp_path, monkeypatch):
    """Configure the four trusted roots for tests that write their own artifacts."""
    from app.core import config
    from app.storage.manager import get_storage_manager

    for setting, name in (
        ("PROJECTS_DIR", "projects"),
        ("VOICES_DIR", "voices"),
        ("TRANSIENT_DIR", "transient"),
        ("REPORT_DIR", "reports"),
    ):
        root = tmp_path / name
        root.mkdir()
        monkeypatch.setattr(config, setting, root)
    return get_storage_manager()


def _default_pytest_lock_path() -> Path:
    """
    Per-checkout lock path so overlapping runs are serialized *within one
    working tree* (the actual memory-pressure risk) without a shared global
    lock forcing unrelated git worktrees to block each other. Derived from the
    resolved worktree root (`REAL_ROOT`) so each checkout gets a stable, unique
    lock file. Override with `PYTEST_SESSION_LOCK_PATH` for explicit control.
    """
    digest = hashlib.sha1(str(REAL_ROOT).encode("utf-8")).hexdigest()[:12]
    return Path(tempfile.gettempdir()) / f"audiobook-factory-pytest-{digest}.lock"


_PYTEST_LOCK_PATH = Path(
    os.environ.get("PYTEST_SESSION_LOCK_PATH") or _default_pytest_lock_path()
)
_ACTIVE_TIMEOUT_SECONDS = _DEFAULT_TEST_TIMEOUT_SECONDS


def _kill_pytest_descendants():
    """
    Reap any child/grandchild processes spawned by this pytest run.
    This catches leaked watchers, worker helpers, and server subprocess trees
    that outlive an individual test.
    """
    try:
        current = psutil.Process()
        descendants = current.children(recursive=True)
    except Exception:
        return

    protected_pids = {os.getpid(), os.getppid()}
    processes = [proc for proc in descendants if proc.pid not in protected_pids]
    if not processes:
        return

    for proc in processes:
        try:
            proc.terminate()
        except Exception:
            pass

    gone, alive = psutil.wait_procs(processes, timeout=2)

    for proc in alive:
        try:
            proc.kill()
        except Exception:
            pass

    psutil.wait_procs(alive, timeout=1)


def _cleanup_test_runtime():
    """
    Best-effort cleanup for runaway subprocesses and worker state.
    This runs before and after each test, and also from the timeout handler.
    """
    try:
        terminate_all_subprocesses()
    except Exception:
        pass
    try:
        _kill_pytest_descendants()
    except Exception:
        pass
    try:
        clear_all_jobs()
    except Exception:
        pass
    try:
        set_paused(False)
        get_gpu_gate().reset()
        get_exclusive_gate().reset()
        # W-PAR task 001: also reset the new per-engine-class semaphores so
        # tests that acquire engine-class slots don't leak into subsequent tests.
        _resources_global_cap_gate.reset()
        for _sem in list(_resources_engine_semaphores.values()):
            _sem.reset()
    except Exception:
        pass
    # Join any lingering progress-heartbeat daemon threads so they cannot leak
    # across tests (they stop quickly once their context manager exits, but a
    # slow final report under coverage can outlive the 0.5s join in the task).
    try:
        import threading
        current = threading.current_thread()
        for t in threading.enumerate():
            if t is not current and t.name.startswith("heartbeat-") and t.is_alive():
                t.join(timeout=1.0)
    except Exception:
        pass


def _timeout_handler(signum, frame):
    _cleanup_test_runtime()
    raise TimeoutError(f"pytest test exceeded {_ACTIVE_TIMEOUT_SECONDS} seconds")


def pytest_configure(config):
    """
    Keep focused local runs from tripping historical coverage gates.
    """
    selected_targets = list(getattr(config.option, "file_or_dir", []) or [])
    focused_run = bool(
        selected_targets
        or getattr(config.option, "keyword", "")
        or getattr(config.option, "markexpr", "")
    )
    if focused_run and getattr(config.option, "cov_fail_under", None):
        config.option.cov_source = []
        config.option.cov_report = []
        config.option.cov_fail_under = 0
    config.addinivalue_line("markers", "timeout(seconds): override the default per-test timeout in seconds")


def pytest_sessionstart(session):
    """
    Prevent overlapping pytest runs in the same working tree from piling up
    worker threads and subprocesses, which can cause severe memory pressure.
    The lock is per-checkout (see `_default_pytest_lock_path`), so runs in
    separate git worktrees do not block each other.
    """
    global _PYTEST_LOCK_FILE
    if fcntl is None:
        return
    _PYTEST_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    _PYTEST_LOCK_FILE = open(_PYTEST_LOCK_PATH, "w")
    try:
        fcntl.flock(_PYTEST_LOCK_FILE.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        pytest.exit(
            f"Another pytest run already holds {_PYTEST_LOCK_PATH}. "
            "Wait for it to finish or remove the stale lock after confirming no pytest process is active.",
            returncode=2,
        )
    _PYTEST_LOCK_FILE.write(str(os.getpid()))
    _PYTEST_LOCK_FILE.flush()


def pytest_sessionfinish(session, exitstatus):
    _cleanup_test_runtime()
    global _PYTEST_LOCK_FILE
    if _PYTEST_LOCK_FILE is None or fcntl is None:
        return
    try:
        fcntl.flock(_PYTEST_LOCK_FILE.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass
    try:
        _PYTEST_LOCK_FILE.close()
    finally:
        _PYTEST_LOCK_FILE = None


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_protocol(item, nextitem):
    """
    Fail a test if it stalls too long so hangs surface as actionable failures.
    """
    global _ACTIVE_TIMEOUT_SECONDS
    timeout_marker = item.get_closest_marker("timeout")
    timeout_seconds = _DEFAULT_TEST_TIMEOUT_SECONDS
    if timeout_marker and timeout_marker.args:
        timeout_seconds = int(timeout_marker.args[0])
    _ACTIVE_TIMEOUT_SECONDS = timeout_seconds

    if timeout_seconds <= 0 or not hasattr(signal, "SIGALRM"):
        yield
        return

    previous_handler = signal.signal(signal.SIGALRM, _timeout_handler)
    signal.setitimer(signal.ITIMER_REAL, timeout_seconds)
    faulthandler.dump_traceback_later(timeout_seconds, repeat=False)
    try:
        yield
    finally:
        faulthandler.cancel_dump_traceback_later()
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous_handler)
        _ACTIVE_TIMEOUT_SECONDS = _DEFAULT_TEST_TIMEOUT_SECONDS

@pytest.fixture(autouse=True)
def fixed_memory_sample(monkeypatch):
    """An unset cap samples memory; fix it so no result depends on the machine running the suite."""
    from app.orchestration.scheduler import cap_default

    monkeypatch.setattr(cap_default, "_cache", {})
    monkeypatch.setattr(
        cap_default,
        "_default_sampler",
        lambda: {
            "ram_total_gb": 24.0,
            "ram_available_gb": 10.0,
            "vram_total_gb": None,
            "vram_used_gb": None,
        },
    )


@pytest.fixture(autouse=True)
def clean_storage():
    """
    Ensures that every test starts with a fresh database and cleared state.
    Storage directory isolation is handled by session-wide environment variables.
    """
    _cleanup_test_runtime()

    # Reset DB env to the session defaults so a prior test's per-test DB (set via
    # os.environ without restore) cannot leak into this one.
    os.environ.update(_SESSION_DB_ENV)

    # Initialize/Reset the database
    init_db()

    # Apply the versioned schema migrations (#232) the same way boot_studio()
    # does in production -- init_db() alone does not add their columns/tables
    # (text_hash, chapter_locks, segment_audio_tombstones), so any test that
    # exercises a real render/write-back path without this would run against
    # a schema production never actually boots with.
    from app.core.boot import run_schema_migrations
    run_schema_migrations()

    # The studio DB is shared for the whole session; init_db() does not clear the
    # render_performance_samples table, so it would otherwise accumulate across tests
    # and make render-history assertions order-dependent. Reset it each test.
    try:
        from app.db.core import get_studio_connection
        _studio_conn = get_studio_connection()
        try:
            _studio_conn.execute("DELETE FROM render_performance_samples")
            _studio_conn.commit()
        finally:
            _studio_conn.close()
    except Exception:
        pass

    # Clear in-memory state and state.json
    clear_all_jobs()
    set_paused(False)
    get_gpu_gate().reset()
    get_exclusive_gate().reset()
    # W-PAR task 001: reset per-engine-class semaphores between tests.
    _resources_global_cap_gate.reset()
    for _sem in list(_resources_engine_semaphores.values()):
        _sem.reset()

    # Reset the shared session workspace so tests do not leak filesystem
    # state into one another. We intentionally operate on the fixed session
    # root rather than any per-test monkeypatched temp directory.
    for storage_dir in (
        SESSION_TEMP / "voices",
        SESSION_TEMP / "projects",
        SESSION_TEMP / "legacy-covers",
        SESSION_TEMP / "reports",
    ):
        try:
            if storage_dir.exists():
                shutil.rmtree(storage_dir)
        except Exception:
            pass
        try:
            storage_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            pass

    # Clear any dependency overrides that a test may have left behind.
    from app.api.web import app as fastapi_app
    fastapi_app.dependency_overrides = {}

    yield

    fastapi_app.dependency_overrides = {}
    _cleanup_test_runtime()


@pytest.fixture(autouse=True)
def detach_file_logging():
    """startup_event() installs the persistent log handler; never let it leak between tests."""
    yield
    from app.core.log_file import teardown_file_logging

    teardown_file_logging()


@pytest.fixture(autouse=True)
def reset_progress_service_singleton():
    """Reset the ProgressService singleton between tests.

    Tests that construct their own local ProgressService(...) instances are NOT
    affected — they never call get_progress_service() or set_progress_service(),
    so this fixture is a no-op for them.

    Tests that need a clock-injected singleton can call
    ``set_progress_service(instance)`` AFTER this fixture runs (it runs first
    because it is autouse and yields).

    Self-constructing tests verified to stay local (do NOT route through global):
    - tests/orchestration/test_progress_logic.py (~13 sites via _make_service())
    - tests/orchestration/test_progress_reconciliation.py:218
    - tests/orchestration/test_progress_service.py:19
    - tests/api/test_websocket_broadcast.py:1435, 1781
    - tests/orchestration/test_progress_contract_v140.py:47 (_make_service())
    """
    from app.orchestration.progress.service import reset_progress_service
    reset_progress_service()
    yield
    reset_progress_service()


@pytest.fixture(autouse=True)
def no_engine_first_start(request, monkeypatch):
    """Keep boot's first-start thread (#635) out of tests that call boot_studio().

    Left running, it writes the engine_first_start setting after its test ends.
    Tests marked ``engine_first_start`` keep the real call.
    """
    if request.node.get_closest_marker("engine_first_start"):
        return
    import app.core.boot
    monkeypatch.setattr(app.core.boot, "run_engine_first_start", lambda: None)


@pytest.fixture(autouse=True)
def reset_job_handler_registry():
    """Reset the JobHandlerRegistry singleton between tests.

    ``app/jobs/registry.py`` holds a module-level ``JobHandlerRegistry``
    singleton, and ``initialize_default_handlers()`` (called from
    ``app/core/boot.py``'s real ``boot_studio()``) is guarded by
    ``if reg.has_any(): return`` — so once any test exercises real boot
    (e.g. ``tests/core/test_boot.py``), the registry stays permanently
    populated with real plugin handlers for the rest of the pytest session.
    A later test building a MagicMock task with ``engine_id="xtts"`` (etc.)
    then gets routed through that REAL registered handler instead of falling
    through to the mocked ``task.run()`` the test actually set up, triggering
    a real (and here, unconfigured) synthesis attempt that legitimately fails
    — a cross-test-pollution bug, not a flake in the polluted test.
    Clearing here forces a fresh, empty registry per test; anything that
    needs it populated (test_boot.py itself, or a test that calls
    ``initialize_default_handlers()``/goes through real boot) re-populates it,
    which is idempotent (plugin discovery just re-scans and re-registers).
    """
    from app.jobs.registry import get_handler_registry
    get_handler_registry().clear()
    yield
    get_handler_registry().clear()


@pytest.fixture
def installed_cloud_engine(tmp_path, monkeypatch):
    """A plugins dir holding the bundled engines plus a manifest-only cloud engine (id ``voxtral``).

    Voxtral installs from its own repo now, so host tests that need an installed
    cloud engine get its manifest from a fixture instead of the checkout.
    """
    import shutil

    import app.core.config as config
    from app.engines import behavior

    root = tmp_path / "plugins"
    root.mkdir()
    repo = Path(__file__).resolve().parent
    for bundled in ("tts_xtts", "tts_mixed"):
        (root / bundled).mkdir()
        shutil.copy(repo / "tts_engines" / bundled / "manifest.json", root / bundled / "manifest.json")
    fixture = repo / "tests" / "fixtures" / "cloud_engine" / "tts_voxtral"
    shutil.copytree(fixture, root / "tts_voxtral")
    monkeypatch.setattr(config, "PLUGINS_DIR", root)
    behavior._load_full_manifest.cache_clear()
    behavior._load_manifest_behavior.cache_clear()
    yield root
    behavior._load_full_manifest.cache_clear()
    behavior._load_manifest_behavior.cache_clear()


@pytest.fixture(autouse=True)
def mock_tts_server_watchdog(monkeypatch):
    """
    Ensures that every test sees a healthy TTS Server watchdog by default.
    This prevents 'EngineUnavailableError' in tests that hit the RemoteBridge.
    """
    from unittest.mock import MagicMock
    import app.engines.watchdog
    import app.engines.registry as _registry_mod
    # Clear the TTL cache so each test fetches fresh from the mocked TTS Server.
    _registry_mod._remote_cache = None
    import app.engines.registry
    import app.engines.bridge_remote

    mock_watchdog = MagicMock()
    mock_watchdog.is_healthy.return_value = True
    mock_watchdog.is_circuit_open.return_value = False
    mock_watchdog.get_url.return_value = "http://127.0.0.1:7862"

    # Mock the client instance
    mock_client = MagicMock()
    mock_client.get_engines.return_value = [
        {
            "engine_id": "xtts",
            "display_name": "XTTS (Mocked)",
            "version": "2.0.1",
            "status": "ready",
            "verified": True,
            "enabled": True,
            "local": True,
            "cloud": False,
            "languages": ["en"],
            "capabilities": ["streaming"]
        },
        {
            "engine_id": "voxtral",
            "display_name": "Voxtral (Mocked)",
            "version": "1.0.0",
            "status": "ready",
            "verified": True,
            "enabled": True,
            "local": False,
            "cloud": True,
            "languages": ["en"],
            "capabilities": ["high_quality"]
        }
    ]
    mock_client.health.return_value = {
        "status": "ok",
        "engines": [
            {"engine_id": "xtts", "status": "ready"},
            {"engine_id": "voxtral", "status": "ready"}
        ]
    }
    mock_client.ping.return_value = True
    mock_watchdog.get_client.return_value = mock_client

    # Force the global watchdog
    original_watchdog = app.engines.watchdog._global_watchdog
    app.engines.watchdog._global_watchdog = mock_watchdog

    # Aggressively patch modules that import these components
    monkeypatch.setattr("app.engines.watchdog.get_watchdog", lambda: mock_watchdog)
    monkeypatch.setattr("app.engines.registry.get_watchdog", lambda: mock_watchdog)

    # Patch TtsClient class in registry so constructor returns our mock
    mock_client_cls = MagicMock(return_value=mock_client)
    monkeypatch.setattr("app.engines.registry.TtsClient", mock_client_cls)

    def mocked_get_client_remote(self):
        if getattr(self, "_tts_client_factory", None) is not None:
            return self._tts_client_factory()
        return mock_client

    monkeypatch.setattr("app.engines.bridge_remote.RemoteBridgeHandler._get_tts_client", mocked_get_client_remote)

    try:
        yield mock_watchdog
    finally:
        app.engines.watchdog._global_watchdog = original_watchdog


@pytest.fixture(autouse=True)
def ample_memory_for_cap_guard(monkeypatch):
    """Unrelated tests must not depend on this machine's free memory.

    The parallel-cap guard samples real RAM at save time; without this a test
    that saves a cap of 4 would pass on a big machine and fail on a small one.
    Tests of the guard itself replace this sampler.
    """
    import app.api.routers.cap_guard as cap_guard

    monkeypatch.setattr(
        cap_guard,
        "sample_resources",
        lambda: {
            "cpu_pct": 1.0,
            "ram_used_gb": 8.0,
            "ram_total_gb": 131072 / 1024,
            "ram_available_gb": 120000 / 1024,
            "vram_used_gb": None,
            "vram_total_gb": None,
        },
    )


atexit.register(_cleanup_test_runtime)


@pytest.fixture(autouse=True)
def tts_server_test_client_token(monkeypatch):
    """A test client for the TTS Server app carries the access token, as Studio does (#808)."""
    import httpx
    from starlette.testclient import TestClient

    def authorize(client, app):
        server = sys.modules.get("app.tts_server.server")
        if server is not None and app is server.app:
            from app.engines.tts_auth import TOKEN_HEADER

            monkeypatch.setattr(server, "_auth_token", "test-token")
            client.headers[TOKEN_HEADER] = "test-token"

    test_client_init = TestClient.__init__
    async_client_init = httpx.AsyncClient.__init__

    def init_test_client(self, app, *args, **kwargs):
        test_client_init(self, app, *args, **kwargs)
        authorize(self, app)

    def init_async_client(self, *args, **kwargs):
        async_client_init(self, *args, **kwargs)
        authorize(self, getattr(kwargs.get("transport"), "app", None))

    monkeypatch.setattr(TestClient, "__init__", init_test_client)
    monkeypatch.setattr(httpx.AsyncClient, "__init__", init_async_client)
