"""Audition: one line of a book rendered in a few candidate voices.

The renders are scratch files under the transient folder, queued through the
orchestrator like any voice preview. They are never chapter audio.
"""

import logging
import time
import uuid

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse

from ...core import config
from ...db import models, state
from ...db.queue import upsert_queue_row
from ...db.speakers import get_speaker_settings
from ...engines.bridge import create_voice_bridge
from ...engines.errors import EngineUnavailableError
from ...orchestration.scheduler.orchestrator import create_orchestrator
from ...orchestration.tasks.sample_test import SampleTestTask
from . import voices_helpers
from .json_body import read_json_body

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["audition"])

MIN_AUDITION_VOICES = 2
MAX_AUDITION_VOICES = 4
MAX_AUDITION_CHARS = 500


def _error(message: str, status: int, **extra) -> JSONResponse:
    return JSONResponse({"status": "error", "message": message, **extra}, status_code=status)


def _candidate_names(raw) -> list[str] | None:
    if not isinstance(raw, list) or not all(isinstance(item, str) for item in raw):
        return None
    names: list[str] = []
    for item in raw:
        name = config.canonical_voice_name(item)
        if name and name not in names:
            names.append(name)
    return names


@router.post("/audition")
async def api_audition_line(request: Request, background_tasks: BackgroundTasks):
    body = await read_json_body(request)
    text = " ".join(str(body.get("text") or "").split())
    if not text:
        return _error("Choose a line to audition.", 400)
    if len(text) > MAX_AUDITION_CHARS:
        return _error(f"An audition line can be at most {MAX_AUDITION_CHARS} characters.", 400)
    try:
        names = _candidate_names(body.get("voices"))
    except ValueError:
        return _error("Invalid voice name.", 400)
    if names is None or not MIN_AUDITION_VOICES <= len(names) <= MAX_AUDITION_VOICES:
        return _error(f"Choose {MIN_AUDITION_VOICES} to {MAX_AUDITION_VOICES} voices.", 400)
    return queue_scratch_renders(
        text, names, allow_cloud=body.get("allow_cloud") is True, background_tasks=background_tasks, label="Audition",
    )


def queue_scratch_renders(
    text: str, names: list[str], *, allow_cloud: bool, background_tasks: BackgroundTasks, label: str,
) -> JSONResponse:
    """Queue one scratch render of *text* per voice, or refuse them all.

    A cloud voice is only sent once the person has agreed (``allow_cloud``).
    """
    try:
        registry = {entry.get("engine_id"): entry for entry in create_voice_bridge().describe_registry()}
    except EngineUnavailableError:
        # Without the registry nothing says which voices leave this computer.
        return _error("The engines are still starting. Try again in a moment.", 503)

    candidates = []
    cloud_voices = []
    for name in names:
        try:
            profile_dir = voices_helpers._existing_voice_profile_dir(name)
        except ValueError:
            return _error("Invalid voice name.", 400)
        if not profile_dir:
            return _error(f"Voice {name} was not found.", 404)
        settings = get_speaker_settings(name)
        engine = settings.get("engine") or ""
        if not engine:
            return _error(f"{name} has no engine set.", 400)
        if not voices_helpers._is_engine_active(engine):
            return _error(voices_helpers._engine_off_message(engine), 400)
        if not voices_helpers._voice_has_generation_material(name):
            return _error(f"{name} is not ready to render yet.", 400)
        if (registry.get(engine) or {}).get("cloud"):
            cloud_voices.append(name)
        candidates.append((name, engine, settings, profile_dir))

    if cloud_voices and not allow_cloud:
        # Nothing is queued until the person has agreed to send the line out.
        return JSONResponse(
            {
                "status": "confirm_cloud",
                "message": "This sends the line to a cloud service, which may charge for it.",
                "cloud_voices": cloud_voices,
            },
            status_code=409,
        )

    orchestrator = create_orchestrator()
    results = []
    for name, engine, settings, profile_dir in candidates:
        job_id = f"abtest-{uuid.uuid4().hex[:8]}"
        title = f"{label}: {name}"
        job = models.Job(
            id=job_id,
            engine="voice_ab_test",
            kind="voice_ab_test",
            chapter_file="",
            status="queued",
            created_at=time.time(),
            speaker_profile=name,
            custom_title=title,
        )
        state.put_job(job)
        upsert_queue_row(job_id, status="queued", custom_title=title, engine="voice_ab_test", kind="voice_ab_test")
        task = SampleTestTask(
            task_id=job_id,
            speaker_profile=name,
            engine_id=engine,
            output_path=config.TRANSIENT_DIR / "voice-ab-test" / job_id / "render.wav",
            voice_profile_dir=profile_dir,
            test_text=text,
            voice_job_settings=settings,
            custom_title=title,
            record_preview=False,
        )
        background_tasks.add_task(orchestrator.submit, task)
        results.append({
            "voice": name,
            "job_id": job_id,
            "audio_url": f"/out/voice-ab-test/{job_id}/render.mp3",
            "cloud": name in cloud_voices,
        })
    return JSONResponse({"status": "ok", "results": results})
