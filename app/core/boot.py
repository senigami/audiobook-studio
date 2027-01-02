"""Studio 2.0 boot sequence.

This module owns the explicit startup wiring for Studio 2.0 subsystems.
Entry points (Gradio app, CLI tools, test fixtures) call ``boot_studio()``
to start any feature-flagged subsystems.

**Why this exists**: The modular architecture rules prohibit import-time
side effects — importing a module must not start threads, mutate global
settings, or reconcile persistent state.  This module provides the single
explicit call site where those side effects are allowed.

Usage::

    # In the main app entry point (e.g. app/web.py or run.py):
    from app.core.boot import boot_studio
    boot_studio()

    # In test fixtures that need the TTS Server:
    from app.core.boot import boot_tts_server
    boot_tts_server()
"""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

from app.core.config import PLUGINS_DIR, BASE_DIR
from app.engines.proc_utils import cleanup_orphaned_tts_server_processes

logger = logging.getLogger(__name__)

_booted = False
# Set once startup recovery has held, resumed or given up on the interrupted jobs.
_recovery_settled = threading.Event()


def startup_recovery_ready() -> bool:
    """Whether the interrupted-jobs list is final for this run."""
    return _recovery_settled.is_set()


def _recovery_enabled() -> bool:
    return os.environ.get("STUDIO_RECOVER_ON_STARTUP", "1") != "0"


def preserve_interrupted_jobs(recovery_contexts: list) -> list:
    """Add the jobs an earlier run left unanswered, and store what will be held.

    Must run before startup deletes stuck jobs or reconciles queue rows: after
    that, the stored record is the only evidence of a held job.
    """
    if not _recovery_enabled():
        return recovery_contexts
    try:
        from app.db.state import get_settings  # noqa: PLC0415
        from app.orchestration.scheduler.recovery import (  # noqa: PLC0415
            load_held_record, merge_held_contexts, save_held_record,
        )

        contexts = merge_held_contexts(load_held_record(), recovery_contexts)
    except Exception:
        logger.warning("Startup Warning: Could not read the held jobs.", exc_info=True)
        return recovery_contexts
    try:
        if contexts and get_settings().get("ask_before_resuming_jobs"):
            save_held_record(contexts)
    except Exception:
        # The merged list still goes on: the older jobs are held with the new ones.
        logger.warning("Startup Warning: Could not store the interrupted jobs.", exc_info=True)
    return contexts


def boot_logging() -> None:
    """Attach the persistent rotating server log (#252). Idempotent, never raises.

    Called first in the startup sequence so everything after it, including
    migrations and recovery, leaves a trace that outlives the terminal.
    """
    from app.core.log_file import setup_file_logging  # noqa: PLC0415

    setup_file_logging()


def run_startup_recovery(recovery_contexts: list) -> None:
    """Re-submit interrupted tasks that were snapshotted before reconciliation.

    This helper is called last in the web.py background boot thread: after
    reconciliation, job-listener registration, the saved pause state being
    restored and the TTS server being started, so recovery progress events
    reach the UI and a paused queue keeps recovered tasks parked.  It is factored out here (boot.py) so tests can invoke it
    directly without spinning uvicorn.

    The ``recovery_contexts`` list must be captured *before* the stuck-job
    clearing step so that evidence of interrupted work is not lost.

    Controlled by the ``STUDIO_RECOVER_ON_STARTUP`` env var (default "1").
    Set to "0" to disable.

    With the ``ask_before_resuming_jobs`` setting on, the orchestrator holds
    the tasks instead, until the person resumes or discards them.

    Args:
        recovery_contexts: Pre-snapshotted list of ``TaskContext`` objects.
    """
    try:
        _recover_or_hold(recovery_contexts)
    finally:
        _recovery_settled.set()


def _recover_or_hold(recovery_contexts: list) -> None:
    if not _recovery_enabled():
        logger.info("Startup: Task recovery disabled (STUDIO_RECOVER_ON_STARTUP=0).")
        return

    if not recovery_contexts:
        logger.info("Startup: No interrupted task(s) to recover.")
        return

    try:
        from app.orchestration.scheduler.orchestrator import create_orchestrator  # noqa: PLC0415
        orchestrator = create_orchestrator()
        from app.db.state import get_settings  # noqa: PLC0415
        if get_settings().get("ask_before_resuming_jobs"):
            held = orchestrator.hold_recovery(recovery_contexts)
            logger.info("Startup: %d interrupted task(s) wait for a resume-or-discard answer.", len(held))
            return
        recovered = orchestrator.recover(contexts=recovery_contexts)
        logger.info("Startup: recovered %d interrupted task(s).", len(recovered))
        # Held jobs from an earlier run were recovered with the rest (the setting is now off).
        from app.orchestration.scheduler.recovery import save_held_record  # noqa: PLC0415
        save_held_record([])
    except Exception:
        logger.warning(
            "Startup Warning: Task recovery failed — interrupted tasks will not be resumed.",
            exc_info=True,
        )


def run_schema_migrations() -> None:
    """Apply pending versioned schema migrations synchronously.

    Factored out of ``boot_studio()`` (#247) so the app entry point can run
    this to completion *before* anything else touches DB state — startup
    recovery, reconciliation, and chapter/segment routes must never run
    concurrently with an in-flight migration. A migration that reshapes
    segment state (like #232's) racing against a recovered job still
    holding pre-migration segment_ids, or a request served mid-migration,
    is exactly the bug this guards against.

    Idempotent: applied migrations are recorded in ``schema_migrations``
    and never re-run, so calling this again (e.g. from ``boot_studio()``'s
    own background-thread boot sequence) is a cheap no-op.

    A failure here is NOT swallowed: booting on a half-migrated schema is
    worse than refusing to boot at all (#233).
    """
    from app.db.migrations.registry import MIGRATIONS  # noqa: PLC0415
    from app.db.migrations.runner import run_migrations  # noqa: PLC0415
    from app.db.chapter_locks import clear_abandoned_chapter_locks  # noqa: PLC0415
    from app.db.core import get_connection, get_db_path  # noqa: PLC0415

    conn = get_connection()
    try:
        run_migrations(conn, MIGRATIONS, db_path=get_db_path())
        removed = clear_abandoned_chapter_locks(conn)
        if removed:
            logger.info("Cleared %d chapter lock(s) left by an earlier run.", removed)
    finally:
        conn.close()


def run_voice_layout_migration() -> None:
    """Move every v1 flat voice folder into the v2 ``voices/<voice>/<variant>/`` layout.

    Runs in the startup handler before the speaker reconciliation and the
    project layout migration, so both of those, and the first request, see the
    v2 voice layout. Idempotent: a voice root that already has ``voice.json``
    is only backfilled. A failure is logged and never stops the boot.
    """
    try:
        from app.domain.voices.migration import migrate_voices_to_v2  # noqa: PLC0415

        if not migrate_voices_to_v2():
            logger.warning("Startup: voice layout migration did not finish; see the error above.")
    except Exception:
        logger.exception("Voice layout migration failed during boot.")


def run_project_layout_migration() -> None:
    """Move every project still in the v1 flat layout into the v2 chapter folders.

    Runs once per project: a manifest already at the current storage version is
    skipped, so a second boot touches nothing. One broken project is logged and
    never stops the others or the boot. Must run after the schema migrations
    and before startup recovery so recovered tasks see the v2 layout.
    """
    from app.db.projects import list_projects  # noqa: PLC0415
    from app.domain.projects.migration import migrate_project_to_v2, project_needs_v2_migration  # noqa: PLC0415
    from app.storage.manager import get_storage_manager  # noqa: PLC0415

    storage = get_storage_manager()
    pending: list[str] = []
    for project in list_projects():
        project_id = str(project["id"])
        try:
            project_dir = storage.get_project_context(project_id).root
            if project_needs_v2_migration(project_dir):
                pending.append(project_id)
        except Exception:
            logger.exception("Could not read the layout version of project %s; continuing.", project_id)

    if not pending:
        return
    logger.info("Startup: %d project(s) need the v2 layout migration; the server accepts requests once it finishes.", len(pending))
    migrated = 0
    for index, project_id in enumerate(pending, 1):
        try:
            logger.info("Startup: migrating project %d/%d (%s).", index, len(pending), project_id)
            if migrate_project_to_v2(project_id):
                migrated += 1
        except Exception:
            logger.exception("Project layout migration failed for project %s; continuing.", project_id)
    logger.info("Startup: project layout migration finished, %d of %d migrated.", migrated, len(pending))


def run_transient_sweep() -> None:
    """Delete week-old transient outputs. Best effort: a failure never stops boot."""
    try:
        from app.storage.transient_sweep import sweep_transient_outputs  # noqa: PLC0415
        sweep_transient_outputs()
    except Exception:
        logger.exception("Transient output sweep failed during boot.")


def boot_studio() -> None:
    """Run the full Studio 2.0 boot sequence.

    Idempotent — safe to call multiple times. Starts the Studio 2.0
    TTS Server watchdog explicitly from the app entry point.
    """
    global _booted  # noqa: PLW0603

    if _booted:
        return

    # 1a. Run the versioned schema-migration runner. _booted is
    # deliberately left False on failure so a fixed migration can be
    # retried by calling boot_studio() again. When the app entry point
    # (web.py) already called run_schema_migrations() synchronously
    # before this, this call is a no-op re-check (see #247).
    run_schema_migrations()

    _booted = True

    # 1b. Run legacy one-shot data migrations (v1 -> v2 state.json import
    # etc.) These remain self-guarding/idempotent and best-effort; they are
    # not part of the versioned schema-migration runner above.
    try:
        from app.db.migration import migrate_state_json_to_db  # noqa: PLC0415
        migrate_state_json_to_db()
    except Exception:
        logger.exception("Database migration failed during boot sequence.")

    # 2. Initialize job handlers
    try:
        from app.jobs.registry import initialize_default_handlers  # noqa: PLC0415
        initialize_default_handlers()
    except Exception:
        logger.exception("Job handler initialization failed during boot.")

    # 3. Install the ProgressService singleton (idempotent — no-op if already set).
    try:
        from app.orchestration.progress.service import (  # noqa: PLC0415
            create_progress_service,
            get_progress_service,
            set_progress_service,
        )
        existing = get_progress_service()
        # get_progress_service() lazily creates an instance; if it was already
        # installed by a prior boot_studio() call the singleton is unchanged.
        # If it was newly created by the lazy path we've now installed it.
        # Either way, ensure it is registered.
        set_progress_service(existing)
    except Exception:
        logger.exception("ProgressService singleton installation failed during boot.")

    # 4. Clear out transient outputs nobody will read again.
    run_transient_sweep()

    # 5. Start services
    if boot_tts_server():
        # 6. Verify and turn on bundled engines in the background (#635).
        run_engine_first_start()


def run_engine_first_start() -> None:
    """Start the first-start engine check on its own daemon thread and return at once.

    Verifying an engine can take a minute while its model loads, so it never
    holds up boot, startup recovery or the TTS Server's READY handshake.
    Never raises.
    """
    try:
        from app.engines.first_start import start_first_start_thread  # noqa: PLC0415

        start_first_start_thread()
    except Exception:
        logger.exception("Could not start the first-start engine check.")


def boot_tts_server(
    *,
    plugins_dir: Path | None = None,
    port: int = 7862,
    host: str = "127.0.0.1",
) -> bool:
    """Start the TTS Server watchdog. Returns True when its first start succeeded.

    This function is the **only** place where the watchdog subprocess is
    started.  It must be called from an explicit app entry point, never
    from module import time.

    Args:
        plugins_dir: Path to the engine plugins directory (default: ``./tts_engines``).
        port: Starting port number (default: 7862).
        host: Bind address (default: 127.0.0.1).
    """
    from app.engines.watchdog import WatchdogError, start_watchdog  # noqa: PLC0415

    try:
        cleanup_orphaned_tts_server_processes(
            server_script=BASE_DIR / "tts_server.py",
            plugins_dir=plugins_dir or PLUGINS_DIR,
        )
        start_watchdog(
            plugins_dir=plugins_dir or PLUGINS_DIR,
            port=port,
            host=host,
        )
        logger.info("TTS Server watchdog started via boot sequence.")
        return True
    except WatchdogError:
        logger.exception(
            "TTS Server failed its first start during boot. "
            "The watchdog keeps retrying; TTS services are unavailable until it succeeds."
        )
    except Exception:
        logger.exception(
            "TTS Server watchdog failed to start during boot. "
            "TTS services will be unavailable."
        )
    return False
