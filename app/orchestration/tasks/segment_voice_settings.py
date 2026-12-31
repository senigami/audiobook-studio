"""Per-group voice settings for chapter fan-out children.

A chapter render sends each render group to the TTS Server on its own. The
request must carry the group's own voice profile settings (the stock voice id,
model, speed) the same way a single segment generate does through the mixed
handler (``tts_engines/tts_mixed/handler.py`` ``_render_segment``). Which keys
travel is decided by ``extract_engine_settings`` from the engine's manifest, so
nothing here branches on an engine id.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


def profile_synthesis_settings(engine_id: str, profile_name: str | None) -> dict[str, Any]:
    """Return the synthesis settings a voice profile carries for ``engine_id``.

    Empty when there is no profile or its settings cannot be read; the engine
    then reports what is missing, as it would for any other request.
    """
    if not engine_id or not profile_name:
        return {}
    try:
        from app.db.speakers import get_speaker_settings  # noqa: PLC0415
        from app.engines.behavior import extract_engine_settings  # noqa: PLC0415

        return extract_engine_settings(engine_id, get_speaker_settings(profile_name))
    except Exception:
        logger.warning("Could not read voice settings for profile %r.", profile_name, exc_info=True)
        return {}
