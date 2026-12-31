"""Chapter-level render submission: enqueue-for-render and bake.

Split out of the former monolithic ``generation.py`` (Task 003 — API router
split).
"""
from __future__ import annotations
import threading
import time
import uuid
import logging
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Form, BackgroundTasks
from fastapi.responses import JSONResponse
from ...domain.chunk_groups import build_chapter_queue_title, default_voice_profile
from ...db import (
    add_to_queue as db_add_to_queue, get_chapter_segments,
    get_connection, get_chapter, get_project
)
from ...db.queue import upsert_queue_row, remove_from_queue

from ...db.models import Job
from ...db.state import put_job, get_settings, delete_jobs
from ...orchestration.scheduler.orchestrator import create_orchestrator
from ...engines.voice_engines import resolve_tts_engine_for_profiles
from ...engines.behavior import chapter_queue_engine, supports_bake_rendering
from ...core.config import get_chapter_dir
from ...utils.render_trace import trace
from ..ws import broadcast_chapter_updated, broadcast_queue_update
from .chapters import api_reset_chapter_audio_route
from .generation_shared import (
    _resolved_segment_profiles,
    _validate_generation_engines,
    _ensure_engines_enabled,
    _engines_for_profiles,
    _build_chapter_synthesis_task,
)

router = APIRouter(tags=["generation"])
logger = logging.getLogger(__name__)

# One enqueue at a time: a rebuild resets the chapter's rows, and doing that
# while another request is still writing its own queues the chapter twice.
_ENQUEUE_LOCK = threading.Lock()


def _drop_unstarted_queue_row(queue_id: str) -> None:
    """Undo the queue row (and any job entry) of a request that is answered 400.

    Without this the row sits in the queue as 'queued' with no task behind it.
    """
    try:
        remove_from_queue(queue_id)
        delete_jobs([queue_id])
    except Exception:
        logger.warning("Could not remove queue row %s after a rejected request", queue_id, exc_info=True)


@router.post("/processing_queue")
def api_add_to_queue(
    background_tasks: BackgroundTasks,
    project_id: str = Form(...),
    chapter_id: str = Form(...),
    split_part: int = Form(0),
    speaker_profile: Optional[str] = Form(None),
    force_rerender: bool = Form(False)
):
    qid: Optional[str] = None
    pending_id: Optional[str] = None
    handed_to_orchestrator = False
    _ENQUEUE_LOCK.acquire()
    try:
        settings = get_settings()
        # Resolve a working voice. Priority chain:
        #   explicit pick → chapter default → book/project default → global default
        # `active_profile` is the FALLBACK for segments that have no voice of their
        # own (the script builder and engine resolution already honor each segment's
        # `speaker_profile_name`). Block ONLY when some segment is unassigned AND
        # there is no default at ANY level — never fall back to an arbitrary voice.
        _chapter_row = get_chapter(chapter_id) or {}
        _project_row = get_project(project_id) or {}
        effective_default = default_voice_profile(speaker_profile, _chapter_row, _project_row, settings)
        seg_profiles = _resolved_segment_profiles(chapter_id)
        has_unassigned = any(not p for p in seg_profiles)
        if has_unassigned and not effective_default:
            return JSONResponse({"status": "error", "message": "No voice available — assign a speaker to this chapter's text or set a default voice in Settings."}, status_code=400)
        active_profile = effective_default or next((p for p in seg_profiles if p), None)

        validation_error = _validate_generation_engines(chapter_id, active_profile, seg_profiles)
        if validation_error:
            return validation_error

        resolved_engine, mixed_engines = resolve_tts_engine_for_profiles(
            seg_profiles,
            default_profile=active_profile,
            fallback_engine=settings.get("default_engine"),
        )
        engines_to_check = _engines_for_profiles(
            seg_profiles,
            settings.get("default_engine"),
        ) or [resolved_engine]

        if force_rerender:
            # A rebuild deletes audio, so nothing may refuse it after this point.
            if _chapter_row.get("project_id") != project_id:
                return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
            engine_error = _ensure_engines_enabled(engines_to_check)
            if engine_error:
                return engine_error
            api_reset_chapter_audio_route(chapter_id)

        # The job is written before its queue row (#524). The queue GET
        # cancels any active row it finds without a job, and the full job is
        # only written after the slow work below, so a GET landing in that
        # window used to cancel this chapter while it was being queued.
        pending_id = f"job-{uuid.uuid4()}"
        put_job(Job(
            id=pending_id,
            project_id=project_id,
            chapter_id=chapter_id,
            engine="",
            status="queued",
            created_at=time.time(),
            force_rerender=force_rerender,
        ), announce=False)
        qid = db_add_to_queue(project_id, chapter_id, split_part, queue_id=pending_id, force_rerender=force_rerender)
        if not qid:
            delete_jobs([pending_id])
            # Already in queue? Return existing ID if possible
            from ...db import get_queue
            existing = [item for item in get_queue() if item['chapter_id'] == chapter_id and item['status'] not in ('done', 'failed', 'cancelled')]
            if existing:
                broadcast_queue_update()
                # Nothing new was queued, and the job already there may cover other lines.
                return JSONResponse({"status": "ok", "queue_id": existing[0]['id'], "already_queued": True})
            return JSONResponse({"status": "error", "message": "Chapter already in queue"}, status_code=400)

        # Sync with job database
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT title, text_content, sort_order FROM chapters WHERE id = ?", (chapter_id,))
            c_item = cursor.fetchone()

        if c_item:
            title, text_content, sort_order = c_item
            display_title = build_chapter_queue_title(title, sort_order)

            # Use v2 nested chapter directory for temporary text assets
            chapter_dir = get_chapter_dir(project_id, chapter_id)
            chapter_dir.mkdir(parents=True, exist_ok=True)

            from ...utils.chapter_files import chapter_text_filename
            temp_filename = chapter_text_filename(split_part)

            from ...utils.pathing import secure_join_flat as _secure_join_flat
            temp_path = _secure_join_flat(chapter_dir, temp_filename)
            temp_path.write_text(text_content or "", encoding="utf-8", errors="replace")

            segs = get_chapter_segments(chapter_id)
            # Check for bakeable segments in the nested segments directory
            from ...utils.pathing import secure_join_flat
            nested_seg_dir = secure_join_flat(chapter_dir, "segments")

            nested_audio_files = {
                entry.name
                for entry in nested_seg_dir.iterdir()
                if entry.is_file()
            } if nested_seg_dir.exists() else set()

            has_bakeable_segments = any(
                s.get("audio_status") == "done"
                and s.get("audio_file_path")
                and s["audio_file_path"] in nested_audio_files
                for s in segs
            )

            # A rebuild was checked before its reset; refusing it here would lose the audio.
            engine_error = None if force_rerender else _ensure_engines_enabled(engines_to_check)
            if engine_error:
                _drop_unstarted_queue_row(qid)
                return engine_error
            queue_engine = chapter_queue_engine(resolved_engine, mixed_engines)

            j = Job(
                id=qid,
                project_id=project_id,
                chapter_id=chapter_id,
                engine=queue_engine,
                chapter_file=temp_filename,
                status="queued",
                created_at=time.time(),
                safe_mode=bool(settings.get("safe_mode", True)),
                make_mp3=bool(settings.get("make_mp3", False)),
                bypass_pause=False,
                custom_title=display_title,
                speaker_profile=active_profile,
                is_bake=has_bakeable_segments,
                force_rerender=force_rerender,
            )

            put_job(j)
            upsert_queue_row(
                qid,
                project_id=project_id,
                chapter_id=chapter_id,
                split_part=split_part,
                status="queued",
                custom_title=display_title,
                engine=queue_engine,
            )

            make_mp3 = bool(settings.get("make_mp3", False))
            audio_filename = f"{Path(temp_filename).stem}.wav"

            # Resolve voice directory/reference for single-engine bridge synthesis
            voice_ref = None
            synthesis_settings = {}
            if queue_engine != "mixed" and active_profile:
                from app.engines.voice_engines import resolve_voice_preview_inputs
                speaker_wav, vdir = resolve_voice_preview_inputs(active_profile)
                voice_ref = speaker_wav
                if vdir:
                    synthesis_settings["voice_profile_dir"] = str(vdir)

            canonical_chapter_dir = get_chapter_dir(project_id, chapter_id)
            output_path = str(canonical_chapter_dir / audio_filename)

            orchestrator = create_orchestrator()
            task = _build_chapter_synthesis_task(
                task_id=qid,
                engine_id=queue_engine,
                chapter_id=chapter_id,
                project_id=project_id,
                output_path=output_path,
                active_profile=active_profile,
                text_content=text_content or "",
                voice_ref=voice_ref,
                display_title=display_title,
                is_bake=has_bakeable_segments,
                safe_mode=bool(settings.get("safe_mode", True)),
                make_mp3=make_mp3,
                synthesis_settings=synthesis_settings,
                force_rerender=force_rerender,
            )
            trace(
                "generation.enqueue_chapter",
                job_id=qid,
                project_id=project_id,
                chapter_id=chapter_id,
                engine_id=queue_engine,
                text_len=len(text_content or ""),
                output_path=output_path,
                active_profile=active_profile,
                has_voice_ref=bool(voice_ref),
                synthesis_settings=synthesis_settings,
                script_group_count=len(task.script or []),
            )
            background_tasks.add_task(orchestrator.submit, task)
            handed_to_orchestrator = True

            broadcast_chapter_updated(chapter_id)
            broadcast_queue_update()
        else:
            # The chapter was deleted mid-request: nothing will run this row.
            _drop_unstarted_queue_row(qid)
            return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)

        return JSONResponse({"status": "ok", "queue_id": qid})
    except Exception:
        logger.warning(
            "Failed to queue chapter %s for project %s",
            chapter_id,
            project_id,
            exc_info=True,
        )
        if qid and not handed_to_orchestrator:
            _drop_unstarted_queue_row(qid)
        elif pending_id and not qid:
            delete_jobs([pending_id])
        return JSONResponse({"status": "error", "message": "Failed to queue chapter"}, status_code=400)
    finally:
        _ENQUEUE_LOCK.release()


@router.post("/generation/bake/{chapter_id}")
def api_bake_chapter(chapter_id: str, background_tasks: BackgroundTasks):
    settings = get_settings()

    with get_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT project_id, title, sort_order, text_content FROM chapters WHERE id = ?", (chapter_id,))
        chapter = cursor.fetchone()
        if not chapter:
            return JSONResponse({"status": "error", "message": "Chapter not found"}, status_code=404)
        project_id = chapter["project_id"]
        text_content = chapter["text_content"]
        display_title = build_chapter_queue_title(chapter["title"], chapter["sort_order"])

    _chapter_row = get_chapter(chapter_id) or {}
    _project_row = get_project(project_id) or {}
    effective_default = default_voice_profile(None, _chapter_row, _project_row, settings)
    seg_profiles = _resolved_segment_profiles(chapter_id)
    has_unassigned = any(not p for p in seg_profiles)
    if has_unassigned and not effective_default:
        return JSONResponse({"status": "error", "message": "No voice available — assign a speaker to this chapter's text or set a default voice in Settings."}, status_code=400)
    active_profile = effective_default or next((p for p in seg_profiles if p), None)

    segs = get_chapter_segments(chapter_id)
    resolved_engine, mixed_engines = resolve_tts_engine_for_profiles(
        seg_profiles,
        default_profile=active_profile,
        fallback_engine=settings.get("default_engine"),
    )
    validation_error = _validate_generation_engines(chapter_id, active_profile, seg_profiles)
    if validation_error:
        return validation_error

    engines_to_check = _engines_for_profiles(
        seg_profiles,
        settings.get("default_engine"),
    ) or [resolved_engine]
    engine_error = _ensure_engines_enabled(engines_to_check)
    if engine_error:
        return engine_error

    # An engine that cannot bake natively also goes through mixed.
    queue_engine = (
        chapter_queue_engine(resolved_engine, mixed_engines)
        if supports_bake_rendering(resolved_engine) else "mixed"
    )

    # Name the bake's files through the shared helper, the same way the
    # chapter enqueue and a recovered bake row do (#462).
    from ...utils.chapter_files import chapter_text_filename, chapter_wav_filename
    from ...utils.pathing import secure_join_flat

    jid = f"bake-{uuid.uuid4().hex[:8]}"
    j = Job(
        id=jid,
        project_id=project_id,
        chapter_id=chapter_id,
        chapter_file=chapter_text_filename(0),
        engine=queue_engine,
        status="queued",
        created_at=time.time(),
        is_bake=True,
        bypass_pause=True,
        speaker_profile=active_profile,
        custom_title=display_title,
    )
    put_job(j)
    upsert_queue_row(
        jid,
        project_id=project_id,
        chapter_id=chapter_id,
        status="queued",
        custom_title=display_title,
        engine=queue_engine,
    )

    make_mp3 = bool(settings.get("make_mp3", False))
    audio_filename = chapter_wav_filename(0)

    # Resolve voice directory/reference for single-engine bridge synthesis
    voice_ref = None
    synthesis_settings = {}
    if queue_engine != "mixed" and active_profile:
        from app.engines.voice_engines import resolve_voice_preview_inputs
        speaker_wav, vdir = resolve_voice_preview_inputs(active_profile)
        voice_ref = speaker_wav
        if vdir:
            synthesis_settings["voice_profile_dir"] = str(vdir)

    canonical_chapter_dir = get_chapter_dir(project_id, chapter_id)
    output_path = str(secure_join_flat(canonical_chapter_dir, audio_filename))

    orchestrator = create_orchestrator()
    task = _build_chapter_synthesis_task(
        task_id=jid,
        engine_id=queue_engine,
        chapter_id=chapter_id,
        project_id=project_id,
        output_path=output_path,
        active_profile=active_profile,
        text_content=text_content or "",
        voice_ref=voice_ref,
        display_title=display_title,
        is_bake=True,
        safe_mode=bool(settings.get("safe_mode", True)),
        make_mp3=make_mp3,
        synthesis_settings=synthesis_settings,
    )
    trace(
        "generation.bake_chapter",
        job_id=jid,
        project_id=project_id,
        chapter_id=chapter_id,
        engine_id=queue_engine,
        text_len=len(text_content or ""),
        output_path=output_path,
        active_profile=active_profile,
        has_voice_ref=bool(voice_ref),
        synthesis_settings=synthesis_settings,
        script_group_count=len(task.script or []),
    )
    background_tasks.add_task(orchestrator.submit, task)

    return JSONResponse({"status": "ok", "job_id": jid})
