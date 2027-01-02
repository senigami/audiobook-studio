"""ACX status for a chapter list, read from cached measurements only."""

from __future__ import annotations

from typing import Any


def add_acx_status(project_id: str, chapters: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Set ``acx_status`` on each chapter: pass, warn, fail, or unknown.

    Never measures: a chapter with no audio, or whose cached measurement is
    missing or older than its audio, reads unknown.
    """
    from app.engines.audio_qa import acx_status  # noqa: PLC0415
    from app.storage.manager import get_storage_manager  # noqa: PLC0415

    storage = get_storage_manager()
    for chapter in chapters:
        status = "unknown"
        filename = chapter.get("audio_file_path")
        if chapter.get("audio_status") == "done" and filename:
            path = storage.resolve_chapter_asset_path(project_id, chapter["id"], "audio", filename=filename)
            if path is not None:
                status = acx_status(path)
        chapter["acx_status"] = status
    return chapters
