"""Shared, non-route helpers used by the generation_* router modules.

Split out of the former monolithic ``generation.py`` (Task 003 — API router
split). These are internal building blocks for chapter/segment render
submission: engine-usability validation and chapter-synthesis task
construction. No routes live here.
"""
from __future__ import annotations
import logging
from pathlib import Path
from typing import Any, List, Optional
from fastapi.responses import JSONResponse
from ...db.state import get_settings
from ...orchestration.scheduler.orchestrator import create_orchestrator
from ...orchestration.tasks.segment_synthesis import (
    ChapterSynthesisTask,
    make_dispatch_segment_bridge_call,
)
from ...engines.voice_engines import resolve_profile_engine
from ...engines.bridge import create_voice_bridge
from ...domain.chunk_groups import rows_as_groups, build_script_entry_for_group
from ...core.config import get_chapter_dir
from ...utils.render_trace import trace

logger = logging.getLogger(__name__)


ENGINES_STARTING_MESSAGE = "Engines are still starting. Try again in a moment."


def _engines_starting_error() -> Optional[JSONResponse]:
    """Until the engine server has reported its engines, naming any of them as
    disabled would be a guess."""
    from app.engines.registry import load_engine_registry  # noqa: PLC0415
    from app.engines.watchdog import get_watchdog  # noqa: PLC0415

    watchdog = get_watchdog()
    if watchdog is None or watchdog.is_circuit_open():
        return None
    # An unhealthy server is restarting, even while the engine list is still cached.
    if watchdog.is_healthy() and load_engine_registry():
        return None
    return JSONResponse({"status": "error", "message": ENGINES_STARTING_MESSAGE}, status_code=503)


def _first_start_error(entry: Optional[dict[str, Any]]) -> Optional[JSONResponse]:
    """An engine still on its first check is neither off nor something to turn on."""
    from app.engines.first_start import not_ready_message  # noqa: PLC0415

    message = not_ready_message(entry) if entry else None
    return JSONResponse({"status": "error", "message": message}, status_code=400) if message else None


def _engine_usable_error(engine_id: str):
    if not engine_id:
        return JSONResponse(
            {
                "status": "error",
                "message": "No TTS engine is currently configured for this voice profile. Please select an engine in Settings."
            },
            status_code=400,
        )

    from ...engines.bridge import create_voice_bridge
    bridge = create_voice_bridge()
    registry = {entry.get("engine_id"): entry for entry in bridge.describe_registry()}
    entry = registry.get(engine_id)
    display_name = (entry.get("display_name") if entry else None) or engine_id.capitalize() or "this engine"
    if bridge.is_engine_updating(engine_id) is True:
        return JSONResponse(
            {"status": "error", "message": f"{display_name} is being updated. Try again when the update has finished."},
            status_code=409,
        )

    # The server may have stopped since the caller looked; that is not "off".
    if starting := _engines_starting_error():
        return starting

    return JSONResponse(
        {
            "status": "error",
            "message": f"Enable {display_name} on the Engines page to use these voices."
        },
        status_code=400,
    )




def _resolved_segment_profiles(chapter_id: str, only_segment_ids: Optional[set[str]] = None) -> list[Optional[str]]:
    from app.domain.chunk_groups import load_chunk_segments, resolve_segment_profile_name
    segments = load_chunk_segments(chapter_id)
    if only_segment_ids:
        segments = [s for s in segments if s["id"] in only_segment_ids]
    return [resolve_segment_profile_name(s, None) for s in segments]


def _ensure_engines_enabled(engine_ids: list[str]) -> Optional[JSONResponse]:
    if engine_ids:
        starting = _engines_starting_error()
        if starting:
            return starting
    bridge = create_voice_bridge()
    registry = {entry.get("engine_id"): entry for entry in bridge.describe_registry()}
    for engine_id in engine_ids:
        if not engine_id:
            return _engine_usable_error(engine_id)
        entry = registry.get(engine_id)
        if waiting := _first_start_error(entry):
            return waiting
        if not entry:
            if not bridge.is_engine_enabled(engine_id):
                return _engine_usable_error(engine_id)
            continue
        if entry.get("can_enable") is False:
            return JSONResponse(
                {
                    "status": "error",
                    "message": entry.get("enablement_message") or f"Enable {engine_id} on the Engines page to use these voices.",
                },
                status_code=400,
            )
        if not bridge.is_engine_enabled(engine_id):
            return _engine_usable_error(engine_id)
    return None


def _validate_generation_engines(
    chapter_id: str,
    active_profile: Optional[str],
    seg_profiles: list[Optional[str]],
) -> Optional[JSONResponse]:
    """Validate that every engine implied by ``seg_profiles`` (plus
    ``active_profile``) is usable. ``seg_profiles`` must be the caller's
    already-resolved ``_resolved_segment_profiles(chapter_id, ...)`` result —
    this function does not re-query it (BE-5: dedupe repeated resolution)."""
    from app.engines.voice_engines import resolve_profile_engine
    from app.engines.bridge import create_voice_bridge

    settings = get_settings()
    profiles = set()
    if active_profile:
        profiles.add(active_profile)
    for p in seg_profiles:
        if p:
            profiles.add(p)

    # Asked before the engine list: a restarting server cannot answer it.
    if profiles and (starting := _engines_starting_error()):
        return starting
    bridge = create_voice_bridge()
    registry = {entry.get("engine_id"): entry for entry in bridge.describe_registry()}

    for profile in profiles:
        engine_id = resolve_profile_engine(profile, fallback_engine=settings.get("default_engine"))
        if not engine_id:
            return JSONResponse(
                {
                    "status": "error",
                    "message": f"No TTS engine is currently configured for voice profile '{profile}'. Please select an engine in Settings."
                },
                status_code=400,
            )

        entry = registry.get(engine_id)
        display_name = (entry.get("display_name") if entry else None) or engine_id.capitalize() or "this engine"

        if waiting := _first_start_error(entry):
            return waiting

        # Check if can_enable is False
        if entry and entry.get("can_enable") is False:
            return JSONResponse(
                {
                    "status": "error",
                    "message": entry.get("enablement_message") or f"Enable {display_name} on the Engines page to use these voices.",
                },
                status_code=400,
            )

        # Check if disabled
        if not bridge.is_engine_enabled(engine_id) or (entry and not entry.get("enabled")):
            return _engines_starting_error() or JSONResponse(
                {
                    "status": "error",
                    "message": f"Engine {display_name} is disabled. Enable {display_name} on the Engines page to use these voices."
                },
                status_code=400,
            )

        # Check if needs setup or invalid config
        if entry:
            status = entry.get("status")
            if status in ("needs_setup", "invalid_config"):
                return JSONResponse(
                    {
                        "status": "error",
                        "message": f"Engine {engine_id} is not ready (status: {status}). Open the Engines page to set up {display_name}."
                    },
                    status_code=400,
                )

    return None


def _build_script_for_chapter(chapter_id: str, project_id: str, default_profile: str, safe_mode: bool = True) -> list[dict[str, Any]]:
    """Build a structured script payload for segment-orchestrated engines."""
    from ...db.segments import get_chapter_segments

    segments = get_chapter_segments(chapter_id)
    groups = rows_as_groups(segments, default_profile)
    chapter_dir = get_chapter_dir(project_id, chapter_id)

    script = [
        build_script_entry_for_group(
            group, chapter_dir, default_profile=default_profile, safe_mode=safe_mode,
        )
        for group in groups
    ]

    trace(
        "generation.script_built",
        project_id=project_id,
        chapter_id=chapter_id,
        default_profile=default_profile,
        safe_mode=safe_mode,
        segment_count=len(segments),
        script_group_count=len(script),
        groups=[
            {
                "id": entry.get("id"),
                "ids": entry.get("ids"),
                "save_path": entry.get("save_path"),
                "weight": entry.get("weight"),
                "text_len": len(str(entry.get("text") or "")),
                "has_speaker_wav": bool(entry.get("speaker_wav")),
                "has_voice_profile_dir": bool(entry.get("voice_profile_dir")),
            }
            for entry in script
        ],
    )

    return script


def _build_chapter_synthesis_task(
    *,
    task_id: str,
    engine_id: str,
    chapter_id: str,
    project_id: str,
    output_path: str,
    active_profile: Optional[str],
    text_content: str,
    voice_ref: Optional[str],
    display_title: str,
    is_bake: bool,
    safe_mode: bool,
    make_mp3: bool,
    synthesis_settings: dict,
    force_rerender: bool = False,
):
    """Construct the live chapter-render task: a per-line fan-out.

    Every chapter is a ``ChapterSynthesisTask``, so each line reaches its
    engine with its own voice. ``engine_id`` comes from
    ``chapter_queue_engine``. Concurrency is capped per engine by the manifest's
    ``max_concurrent_workers``.

    Groups that fail ``group_needs_render`` are the only ones fanned out
    (INV-8), and the already-valid groups still reach the stitch barrier via
    ``group_ready_audio_path`` (the same W-PAR 008 bug-fix contract used by
    recovery reconstruction), bake or not. ``force_rerender`` asks for every
    group to render again, for bake too.
    """
    from ...db.segments import get_chapter_segments as _get_chapter_segments
    from ...domain.chunk_groups import load_chunk_segments
    from ...orchestration.tasks.synthesis import _manifest_resource_claim
    from ...domain.chapters.render_output import group_needs_render, group_ready_audio_path

    chapter_dir = get_chapter_dir(project_id, chapter_id)
    segments = _get_chapter_segments(chapter_id)

    # The parent's own ThreadPoolExecutor bound must not be a SECOND cap
    # below the engine's real concurrency limit — the per-engine-class
    # semaphore (derived per-child from the SAME manifest) is the sole
    # admission gate. Mirroring the child's own cap resolution here means
    # raising a manifest's `max_concurrent_workers` alone is sufficient to
    # enable visible parallelism (no separate chapter-level knob). Mixed
    # chapters may mix engines per group; the parent pool bound is sized to
    # the largest declared cap so no single engine is throttled below its
    # own manifest limit by the parent's pool itself.
    try:
        groups = rows_as_groups(segments, active_profile)
        engine_ids = {group.get("engine") or engine_id for group in groups} or {engine_id}
        max_concurrent_workers = max(
            (_manifest_resource_claim(eid).cap for eid in engine_ids), default=1,
        )
    except Exception:
        logger.warning("Chapter %s: failed to resolve manifest concurrency cap; defaulting to 1.", chapter_id, exc_info=True)
        max_concurrent_workers = 1

    needs_render_fn = None
    resolve_existing_output_fn = None
    # Any render (bake or not) skips groups whose artifact already validates,
    # so a resume or a resync keeps finished segments. Only an explicit
    # force_rerender renders every group again, bake included (queue-jobs
    # spec 3.7; #388, #424).
    if not force_rerender:
        def needs_render_fn(group: dict) -> bool:  # noqa: F811
            return group_needs_render(group, chapter_dir)

        def resolve_existing_output_fn(group: dict) -> Optional[str]:  # noqa: F811
            existing = group_ready_audio_path(group, chapter_dir)
            return str(existing) if existing else None

    def stitch_fn(paths: list[str]) -> None:
        from ...engines.audio_ops import stitch_segments
        from ...domain.chapters.render_output import persist_chapter_render_output
        from ...db import update_segments_status_bulk
        from ...db.state import update_job
        from ...domain.chunk_groups import check_stitch_matches_live_rows
        import time

        # Only the lines this render produced, still as they are now, may be
        # stitched and called current (#522). Raises before any file is written.
        unspoken_ids = check_stitch_matches_live_rows(chapter_id, paths)
        out_wav = Path(output_path)
        rc = stitch_segments(chapter_dir, [Path(p) for p in paths], out_wav, lambda _line: None, lambda: False)
        if rc != 0 or not out_wav.exists():
            # Raise-on-failure contract (review fix, W-PAR 008):
            # ChapterSynthesisTask.run() converts this into a failed
            # TaskResult so the orchestrator's terminal publish records the
            # failure. Previously this swallowed the failure and returned,
            # letting run() report "completed" — the terminal publish then
            # overwrote the failed job status with "done" despite no chapter
            # WAV existing on disk.
            logger.warning("Chapter %s: stitch failed (rc=%s) for task %s.", chapter_id, rc, task_id)
            raise RuntimeError(f"Stitching failed (rc={rc}).")

        # Spoken lines are already done through the guarded write-back; only
        # the lines the audiobook does not speak are marked here.
        update_segments_status_bulk(unspoken_ids, chapter_id, "done")

        persist_chapter_render_output(task_id, chapter_id, out_wav)
        update_job(task_id, status="done", finished_at=time.time(), progress=1.0, output_wav=out_wav.name)

    task = ChapterSynthesisTask(
        task_id=task_id,
        engine_id=engine_id,
        chapter_id=chapter_id,
        project_id=project_id,
        output_path=output_path,
        script=segments,
        # The rows are read again when the render starts, so edits made while
        # the chapter waited in the queue are what renders (#522).
        script_loader=lambda: load_chunk_segments(chapter_id),
        voice_profile_id=active_profile,
        max_concurrent_workers=max_concurrent_workers,
        safe_mode=safe_mode,
        needs_render_fn=needs_render_fn,
        resolve_existing_output_fn=resolve_existing_output_fn,
        stitch_fn=stitch_fn,
    )
    orchestrator = create_orchestrator()
    task._bridge_call = make_dispatch_segment_bridge_call(orchestrator)
    return task


def _engines_for_profiles(profile_names: list[Optional[str]], fallback_engine: Optional[str]) -> list[str]:
    engines: list[str] = []
    seen_profiles: set[str] = set()
    seen_engines: set[str] = set()
    for profile_name in profile_names:
        if not profile_name or profile_name in seen_profiles:
            continue
        seen_profiles.add(profile_name)
        engine_id = resolve_profile_engine(profile_name, fallback_engine)
        if engine_id in seen_engines:
            continue
        seen_engines.add(engine_id)
        engines.append(engine_id)
    return engines
