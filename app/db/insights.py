"""Local insights: totals read from this machine's own databases, nothing else."""

from __future__ import annotations

import logging
from typing import Any, Dict, List

from .core import _db_lock, get_connection, get_studio_connection
from .performance import _PRODUCTION_SAMPLE

logger = logging.getLogger(__name__)

INSIGHTS_VERSION = 1
# Render samples older than this are deleted by the retention policy, so the
# speed and voice figures can only ever describe this window.
SAMPLE_WINDOW_DAYS = 180


def _library_totals() -> Dict[str, Any]:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT COUNT(*) AS books FROM projects")
            books = int(dict(cursor.fetchone() or {}).get("books") or 0)
            cursor.execute(
                """
                SELECT
                    COUNT(*) AS chapters,
                    COALESCE(SUM(CASE WHEN audio_status = 'done' THEN 1 ELSE 0 END), 0) AS chapters_rendered,
                    COALESCE(SUM(CASE WHEN audio_status = 'done' THEN COALESCE(word_count, 0) ELSE 0 END), 0) AS words_rendered,
                    COALESCE(SUM(CASE WHEN audio_status = 'done' THEN COALESCE(audio_length_seconds, 0) ELSE 0 END), 0) AS audio_seconds
                FROM chapters
                """
            )
            row = dict(cursor.fetchone() or {})
    return {
        "books": books,
        "chapters": int(row.get("chapters") or 0),
        "chapters_rendered": int(row.get("chapters_rendered") or 0),
        "words_rendered": int(row.get("words_rendered") or 0),
        "audio_seconds": float(row.get("audio_seconds") or 0.0),
    }


def _render_speed() -> List[Dict[str, Any]]:
    with _db_lock:
        with get_studio_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                f"""
                SELECT
                    engine,
                    COUNT(*) AS renders,
                    COALESCE(SUM(chars), 0) AS chars,
                    COALESCE(SUM(COALESCE(audio_duration_seconds, 0)), 0) AS audio_seconds,
                    COALESCE(SUM(duration_seconds), 0) AS render_seconds,
                    COALESCE(SUM(CASE WHEN COALESCE(audio_duration_seconds, 0) > 0 THEN duration_seconds ELSE 0 END), 0) AS measured_render_seconds
                FROM render_performance_samples
                WHERE {_PRODUCTION_SAMPLE}
                GROUP BY engine
                ORDER BY renders DESC, engine ASC
                """
            )
            rows = [dict(row) for row in cursor.fetchall()]
    speeds = []
    for row in rows:
        audio = float(row.get("audio_seconds") or 0.0)
        spent = float(row.get("render_seconds") or 0.0)
        # Only the renders whose audio was measured: the rest would drag the speed down.
        measured = float(row.get("measured_render_seconds") or 0.0)
        speeds.append({
            "engine": row.get("engine"),
            "renders": int(row.get("renders") or 0),
            "audio_seconds": audio,
            "render_seconds": spent,
            # Seconds of audio made per second of rendering; None when either
            # side was never measured, so the page never shows a made-up speed.
            "speed_ratio": round(audio / measured, 2) if audio > 0 and measured > 0 else None,
            "chars_per_second": round(float(row.get("chars") or 0) / spent, 1) if spent > 0 else None,
        })
    return speeds


def _voice_usage() -> List[Dict[str, Any]]:
    with _db_lock:
        with get_studio_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                f"""
                SELECT
                    speaker_profile AS voice,
                    COUNT(*) AS renders,
                    COALESCE(SUM(COALESCE(word_count, 0)), 0) AS words,
                    COALESCE(SUM(COALESCE(audio_duration_seconds, 0)), 0) AS audio_seconds
                FROM render_performance_samples
                WHERE {_PRODUCTION_SAMPLE} AND TRIM(COALESCE(speaker_profile, '')) != ''
                GROUP BY speaker_profile
                ORDER BY audio_seconds DESC, renders DESC, voice ASC
                """
            )
            rows = [dict(row) for row in cursor.fetchall()]
    return [
        {
            "voice": row.get("voice"),
            "renders": int(row.get("renders") or 0),
            "words": int(row.get("words") or 0),
            "audio_seconds": float(row.get("audio_seconds") or 0.0),
        }
        for row in rows
    ]


def get_local_insights() -> Dict[str, Any]:
    """Summarize what this install has produced, from its own rows only."""
    try:
        library = _library_totals()
    except Exception:
        logger.warning("Failed to read library totals for insights", exc_info=True)
        library = {"books": 0, "chapters": 0, "chapters_rendered": 0, "words_rendered": 0, "audio_seconds": 0.0}
    try:
        render_speed = _render_speed()
        voices = _voice_usage()
    except Exception:
        logger.warning("Failed to read render samples for insights", exc_info=True)
        render_speed, voices = [], []
    return {
        "insights_version": INSIGHTS_VERSION,
        "library": library,
        "render_speed": render_speed,
        "voices": voices,
        "sample_window_days": SAMPLE_WINDOW_DAYS,
    }
