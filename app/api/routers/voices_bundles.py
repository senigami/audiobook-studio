import logging
from fastapi import APIRouter, File, UploadFile
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from .engines_plugins import _read_capped_upload
from .voices_helpers import get_voices_dir
from ...utils.pathing import safe_basename
from ...domain.voices.bundles import VoiceBundleError, VoiceNotReadyError, export_voice_bundle, import_voice_bundle
from ...db.speakers import sync_speakers_from_profiles

logger = logging.getLogger(__name__)

router = APIRouter()

@router.get("/{voice_name}/bundle/download")
def download_voice_bundle_route(voice_name: str, include_source_wavs: bool = False):
    from ...domain.voices.migration import migrate_voices_to_v2
    migrate_voices_to_v2()

    try:
        bundle = export_voice_bundle(
            get_voices_dir(),
            voice_name,
            include_source_wavs=include_source_wavs,
        )
    except VoiceNotReadyError as exc:
        return JSONResponse({"status": "error", "message": str(exc)}, status_code=400)
    except VoiceBundleError as exc:
        logger.warning("Voice bundle export error for %s: %s", voice_name, exc)
        return JSONResponse(
            {"status": "error", "message": "Voice export failed due to invalid bundle structure"},
            status_code=400,
        )
    except Exception as e:
        logger.exception("Failed to export voice bundle for %s", voice_name)
        return JSONResponse({"status": "error", "message": "Voice export failed"}, status_code=500)

    safe_filename = safe_basename(f"{voice_name}.voice.zip")
    return Response(
        bundle,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


@router.post("/bundle/import")
async def import_voice_bundle_route(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".zip"):
        return JSONResponse({"status": "error", "message": "Upload a .zip voice bundle."}, status_code=400)

    try:
        content = await _read_capped_upload(file)
        if content is None:
            return JSONResponse(
                {"status": "error", "message": "Voice bundle exceeds the maximum allowed size."},
                status_code=413,
            )
        result = await run_in_threadpool(import_voice_bundle, get_voices_dir(), content)
        await run_in_threadpool(sync_speakers_from_profiles, get_voices_dir())
        return JSONResponse({"status": "ok", **result})
    except VoiceBundleError as exc:
        logger.warning("Voice bundle validation/import error for %s: %s", file.filename, exc)
        return JSONResponse(
            {"status": "error", "message": "Invalid voice bundle."},
            status_code=400,
        )
    except Exception as e:
        logger.exception("Failed to import voice bundle %s", file.filename)
        return JSONResponse({"status": "error", "message": "Voice import failed"}, status_code=500)
