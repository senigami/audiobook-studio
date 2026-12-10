"""Shared utilities for the voice bridge."""

from __future__ import annotations
from typing import Any
from app.engines.behavior import extract_engine_settings
from app.engines.errors import EngineRequestError

# Boundary enforced by tests/orchestration/test_import_boundaries.py: this module must not
# Keep bridge utilities independent of the API, database and worker loop.


def extract_engine_id(request: dict[str, Any]) -> str:
    """Extract and validate engine_id from a request dictionary."""
    engine_id = str(request.get("engine_id") or "").strip()
    if not engine_id:
        raise EngineRequestError("Voice requests must include engine_id.")
    return engine_id


def extract_synthesis_settings(request: dict[str, Any]) -> dict[str, Any]:
    """Extract per-request synthesis settings for the TTS Server path."""
    return extract_engine_settings(extract_engine_id(request), request)


def infer_audio_format(output_path: str) -> str:
    """Infer audio format from output path extension."""
    return "mp3" if output_path.lower().endswith(".mp3") else "wav"
