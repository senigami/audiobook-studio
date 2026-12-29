import os
import time
import uuid
import json
import logging
import shutil
from pathlib import Path
from typing import Optional, Dict, Any

from ..utils.pathing import secure_join_flat
from .core import _db_lock, get_connection, init_db

logger = logging.getLogger(__name__)

def migrate_state_json_to_db():
    from .state_helpers import get_state_file
    state_file = get_state_file()
    if not state_file.exists():
        return

    init_db()

    # 1. Load state_data
    try:
        raw = state_file.read_text(encoding="utf-8", errors="replace").strip()
        if not raw:
            state_data = {}
        else:
            state_data = json.loads(raw)
    except Exception:
        logger.warning("Error loading state.json for migration", exc_info=True)
        return

    # 2. Perform DB migrations (Jobs and DB-resident metrics)
    # Read before the database lock: it comes from settings, under the state lock.
    from ..engines.voice_engines import get_default_profile_engine
    default_engine = get_default_profile_engine()

    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()

            # Migrate Jobs
            cursor.execute("SELECT COUNT(*) FROM projects")
            count = cursor.fetchone()[0]
            if count == 0:
                jobs = state_data.get("jobs", {})
                if jobs:
                    project_id = str(uuid.uuid4())
                    now = time.time()
                    cursor.execute("""
                        INSERT INTO projects (id, name, series, author, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, (project_id, "Imported Project", "Legacy Data", None, now, now))

                    for jid, jdata in jobs.items():
                        chap_id = str(uuid.uuid4())
                        audio_status = 'unprocessed'
                        if jdata.get("status") == "done": audio_status = 'done'
                        elif jdata.get("status") in ["queued", "running"]: audio_status = 'processing'

                        cursor.execute("""
                            INSERT INTO chapters (id, project_id, title, sort_order, audio_status, audio_file_path, text_last_modified, predicted_audio_length)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """, (
                            chap_id,
                            project_id,
                            jdata.get("custom_title") or jdata.get("chapter_file", "Unknown Chapter"),
                            0,
                            audio_status,
                            jdata.get("output_mp3") or jdata.get("output_wav"),
                            now,
                            jdata.get("eta_seconds", 0)
                        ))
                    conn.commit()
                    logger.info("Successfully migrated legacy state.json jobs into the database")

            # Migrate DB-resident metrics blob
            try:
                from .legacy_migration import migrate_db_performance_metrics
                if migrate_db_performance_metrics(cursor, default_engine=default_engine):
                    conn.commit()
                    logger.info("Successfully migrated legacy performance metrics blob in DB")
            except Exception:
                pass

    # 3. Perform state.json cleanup (Settings and Metrics)
    try:
        from .legacy_migration import ensure_state_migrated, migrate_settings
        from .state_helpers import _STATE_LOCK, _commit_state_no_lock, _load_state_for_update_no_lock

        # Import history from a scratch copy outside the state lock (it is slow and
        # idempotent), then apply the cleanup to the live state under the lock so a job
        # committed in the meantime is kept.
        scratch = json.loads(json.dumps(state_data))
        if ensure_state_migrated(scratch):
            drop_metrics = "performance_metrics" in state_data and "performance_metrics" not in scratch
            if drop_metrics:
                # v1's speed calibration lives in the blob that is about to be dropped.
                from .legacy_migration import migrate_performance_metrics
                from .state_performance import _read_engine_cps_only, update_performance_metrics
                engine_cps = migrate_performance_metrics(json.loads(json.dumps(state_data["performance_metrics"]))).get("engine_cps")
                if isinstance(engine_cps, dict):
                    # A calibration already stored by 2.0 is newer than anything v1 measured.
                    stored = _read_engine_cps_only()
                    missing = {eid: cps for eid, cps in engine_cps.items() if eid not in stored}
                    if missing:
                        update_performance_metrics(engine_cps=missing)
            with _STATE_LOCK:
                live = _load_state_for_update_no_lock()
                before = json.dumps(live, sort_keys=True)
                if isinstance(live.get("settings"), dict):
                    live["settings"] = migrate_settings(live["settings"])
                if drop_metrics:
                    live.pop("performance_metrics", None)
                if json.dumps(live, sort_keys=True) != before:
                    _commit_state_no_lock(live)
            logger.info("Cleaned up legacy engine-keys from state.json")
    except Exception as e:
        logger.debug("Minor: Non-job state migration skipped or failed: %s", e)

def migrate_legacy_project_covers() -> int:
    """
    Copy shared v1 covers into project-local storage and repoint their DB links.
    """
    from ..core import config

    candidates: list[tuple[str, Path, Path, str]] = []
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT id, cover_image_path FROM projects WHERE cover_image_path LIKE '/out/covers/%'")
            rows = cursor.fetchall()
            for row in rows:
                project_id = row["id"]
                cover_image_path = row["cover_image_path"]
                if not cover_image_path:
                    continue

                shared_name = cover_image_path.removeprefix("/out/covers/")
                try:
                    shared_path = secure_join_flat(config.LEGACY_COVER_DIR, shared_name)
                except ValueError:
                    continue
                if not shared_path.is_file():
                    continue

                new_name = f"cover{Path(shared_name).suffix.lower()}"
                try:
                    destination = secure_join_flat(config.get_project_cover_dir(project_id), new_name)
                except ValueError:
                    logger.warning("Migration cover destination escapes project %s", project_id)
                    continue
                new_virtual_path = f"/projects/{project_id}/cover/{new_name}"
                candidates.append((project_id, shared_path, destination, new_virtual_path))

    migrated_updates: list[tuple[str, str]] = []
    from ..storage.manager import get_storage_manager
    storage = get_storage_manager()

    for project_id, shared_path, destination, new_virtual_path in candidates:
        # Rule 9: Locally visible containment check via abstraction
        if not storage.is_safe(destination):
             logger.warning("Migration destination escapes projects root: %s", destination)
             continue

        os.makedirs(destination.parent, exist_ok=True)

        try:
            # The source was resolved in the shared cover root, which is migration-only.
            if destination != shared_path:
                shutil.copy2(shared_path, destination)
            migrated_updates.append((project_id, new_virtual_path))
        except Exception:
            logger.warning("Failed to migrate legacy shared cover %s for project %s", shared_path, project_id, exc_info=True)

    if migrated_updates:
        with _db_lock:
            with get_connection() as conn:
                cursor = conn.cursor()
                for project_id, new_virtual_path in migrated_updates:
                    cursor.execute(
                        "UPDATE projects SET cover_image_path = ?, updated_at = ? WHERE id = ?",
                        (new_virtual_path, time.time(), project_id),
                    )
                conn.commit()

    return len(migrated_updates)


def _resolve_profile_dir(voices_dir: Path, profile_name: Optional[str]) -> Optional[Path]:
    """The existing v2 profile folder a profile name points at, or None."""
    from .speaker_paths import resolve_existing_profile_dir

    if not profile_name:
        return None
    try:
        return resolve_existing_profile_dir(voices_dir, profile_name)
    except ValueError:
        return None


def migrate_voice_profiles(voices_dir: Optional[Path] = None) -> None:
    """
    Migration: Reconciles speaker metadata and default profile assignments
    during transition to v2 storage.
    """
    from ..core import config
    from .speakers import normalize_profile_metadata
    voices_dir = voices_dir or config.VOICES_DIR

    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT id, name, default_profile_name FROM speakers ORDER BY name ASC")
            speakers = [dict(row) for row in cursor.fetchall()]

    if not speakers:
        return

    pending_updates = []
    trusted_voices_root = os.path.abspath(os.fspath(voices_dir))

    # Pre-scan voices root once
    try:
        root_entries = {e.name: e for e in os.scandir(trusted_voices_root) if e.is_dir()}
    except OSError:
        return

    for speaker in speakers:
        speaker_name = speaker["name"]
        from ..storage.manager import get_storage_manager
        storage = get_storage_manager()
        voice_dir = storage.get_voice_dir(speaker_name)

        if not voice_dir.is_dir():
            continue

        # Check for v2 structure
        voice_json = voice_dir / "voice.json"
        has_default_variant = True
        if voice_json.exists():
            # Authoritative V2 structure: the Default variant, else the voice's
            # recorded default variant (a v1 "Male - Young" has no Default).
            variant_dir = voice_dir / "Default"
            if not variant_dir.is_dir():
                has_default_variant = False
                resolved = _resolve_profile_dir(voices_dir, speaker_name)
                if resolved is None:
                    continue
                variant_dir = resolved
            meta_path_full = variant_dir / "profile.json"
        else:
            # LEGACY FALLBACK: Flat layout
            meta_path_full = voice_dir / "profile.json"

        if not meta_path_full.exists():
            continue

        meta: Dict[str, Any] = {}
        try:
            with open(meta_path_full, "r", encoding="utf-8") as f:
                meta = json.loads(f.read())
        except Exception:
            logger.warning("Failed to read base profile metadata for %s", meta_path_full, exc_info=True)
            continue

        # Normalize in memory
        orig_meta = meta.copy()
        meta = normalize_profile_metadata(speaker_name, meta, persist=False)

        if meta != orig_meta:
            try:
                with open(meta_path_full, "w", encoding="utf-8") as f:
                    f.write(json.dumps(meta, indent=2))
            except Exception:
                logger.warning("Failed to persist base profile metadata for %s", speaker_name, exc_info=True)

        current_default = speaker.get("default_profile_name")
        if current_default != speaker_name:
            # With a Default variant the speaker name is always the default
            # (unchanged rule). Without one, only a default that names no
            # existing profile (v1's "Male_1") is repointed: a valid choice
            # such as "Dracula - Calm" is the user's and stays.
            if has_default_variant or _resolve_profile_dir(voices_dir, current_default) is None:
                pending_updates.append((speaker_name, time.time(), speaker["id"]))

    if pending_updates:
        with _db_lock:
            with get_connection() as conn:
                cursor = conn.cursor()
                cursor.executemany(
                    "UPDATE speakers SET default_profile_name = ?, updated_at = ? WHERE id = ?",
                    pending_updates
                )
                conn.commit()
