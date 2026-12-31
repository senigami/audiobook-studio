"""Chapter render output helpers shared by the live render and recovery (#531).

The chapter fan-out, its recovery path and the generation route decide which
line groups still need audio and record the stitched chapter file. They used
to import these as private helpers from the Mixed engine's handler; they are
engine-agnostic and live here instead, so app code never reaches into an
engine package.
"""
from __future__ import annotations

import logging
import time
from pathlib import Path

logger = logging.getLogger(__name__)


def group_needs_render(group: dict, chapter_dir: Path) -> bool:
    """Whether a line group's audio is missing, invalid or not yet recorded done.

    The same gate the engines use (``StudioPluginContext.group_needs_render``,
    INV-3): a validated artifact plus every member row ``done`` on that file.
    Creates the chapter's ``segments/`` folder, as the handler's copy did.
    """
    from studio_plugin_sdk.context import StudioPluginContext  # noqa: PLC0415

    chapter_dir = Path(chapter_dir)
    (chapter_dir / "segments").mkdir(parents=True, exist_ok=True)
    return StudioPluginContext(engine_id=str(group.get("engine") or "")).group_needs_render(group, chapter_dir)


def is_valid_audio_artifact(path: Path) -> bool:
    """Whether an engine's output file holds audio: the check chapter lines get (INV-3)."""
    from studio_plugin_sdk.context import StudioPluginContext  # noqa: PLC0415

    return StudioPluginContext(engine_id="").is_valid_segment_artifact(Path(path))


def group_ready_audio_path(group: dict, chapter_dir: Path) -> Path | None:
    """The group's recorded audio file, when it is on disk."""
    audio_path = group["segments"][0].get("audio_file_path")
    if not audio_path:
        return None
    candidate = Path(chapter_dir) / "segments" / audio_path
    return candidate if candidate.exists() else None


def persist_chapter_render_output(job_id: str, chapter_id: str, output_path: Path) -> None:
    """Record a stitched chapter file as the chapter's audio. Logs and continues on failure."""
    from app.db.chapters import update_chapter  # noqa: PLC0415
    from app.engines.audio_ops import get_audio_duration  # noqa: PLC0415

    generated_at = time.time()
    duration = get_audio_duration(output_path)
    try:
        update_chapter(
            chapter_id,
            audio_status="done",
            audio_file_path=output_path.name,
            audio_generated_at=generated_at,
            audio_length_seconds=duration,
        )
        logger.info(
            "[chapter-render] persist job=%s chapter=%s output_file=%s audio_length=%s",
            job_id,
            chapter_id,
            output_path.name,
            duration,
        )
    except Exception:
        logger.warning("Failed to persist chapter %s completion metadata for job %s", chapter_id, job_id, exc_info=True)
