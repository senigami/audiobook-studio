from __future__ import annotations
import time
import logging
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from .core import _db_lock, get_studio_connection

logger = logging.getLogger(__name__)
_STATS_RESET_KEY = "render_stats_reset_at"


def _ensure_settings_table(cursor) -> None:
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    """)

def record_render_sample(
    engine: str,
    chars: int,
    segment_count: int,
    duration_seconds: float = 0.0,
    tts_model: Optional[str] = None,
    word_count: Optional[int] = None,
    cps: Optional[float] = None,
    seconds_per_segment: Optional[float] = None,
    job_id: Optional[str] = None,
    project_id: Optional[str] = None,
    chapter_id: Optional[str] = None,
    speaker_profile: Optional[str] = None,
    render_group_count: int = 0,
    started_at: Optional[float] = None,
    audio_duration_seconds: Optional[float] = None,
    completed_at: Optional[float] = None,
    synthesis_duration_seconds: Optional[float] = None,
    model_load_seconds: Optional[float] = None,
    sum_segment_render_seconds: Optional[float] = None,
    sample_type: Optional[str] = None,
    **kwargs,
):

    if (synthesis_duration_seconds is None or synthesis_duration_seconds <= 0) and sum_segment_render_seconds is not None and sum_segment_render_seconds > 0:
        synthesis_duration_seconds = sum_segment_render_seconds

    if synthesis_duration_seconds is None or synthesis_duration_seconds <= 0:
        raise ValueError("synthesis_duration_seconds is mandatory and must be positive")

    # If duration_seconds is not provided or <= 0, fall back to synthesis duration
    if duration_seconds <= 0.0:
        duration_seconds = synthesis_duration_seconds

    if chars < 0:
        return

    if model_load_seconds is not None and sum_segment_render_seconds is not None:
        post_start_window = duration_seconds - model_load_seconds
        inter_group_overhead_seconds = max(0.0, post_start_window - sum_segment_render_seconds)
    else:
        inter_group_overhead_seconds = max(0.0, duration_seconds - synthesis_duration_seconds)

    if cps is None:
        if sum_segment_render_seconds is not None and sum_segment_render_seconds > 0:
            cps = round(chars / sum_segment_render_seconds, 2)
        elif synthesis_duration_seconds > 0:
            cps = round(chars / synthesis_duration_seconds, 2)

    if seconds_per_segment is None and duration_seconds > 0:
        seconds_per_segment = round(duration_seconds / max(1, segment_count), 2)
    if word_count is None:
        word_count = 0

    if cps is None or seconds_per_segment is None:
        return  # Cannot record invalid sample

    with _db_lock:
        with get_studio_connection() as conn:
            cursor = conn.cursor()
            _ensure_settings_table(cursor)
            completed_at = completed_at or time.time()
            cursor.execute(
                """
                INSERT INTO render_performance_samples (
                    job_id, project_id, chapter_id, engine, tts_model, speaker_profile,
                    chars, word_count, segment_count, render_group_count, started_at,
                    completed_at, duration_seconds, synthesis_duration_seconds,
                    inter_group_overhead_seconds, model_load_seconds, sum_segment_render_seconds,
                    sample_type, cps, seconds_per_segment,
                    audio_duration_seconds
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    job_id, project_id, chapter_id, engine, _normalize_tts_model(tts_model), speaker_profile,
                    chars, max(0, int(word_count or 0)), segment_count, render_group_count, started_at,
                    completed_at, duration_seconds, synthesis_duration_seconds,
                    inter_group_overhead_seconds, model_load_seconds, sum_segment_render_seconds,
                    sample_type, cps, seconds_per_segment,
                    audio_duration_seconds,
                ),
            )
            conn.commit()




def engine_sample_count(engine: str) -> int:
    """Return the number of recorded render samples for *engine*.

    Used as the maturity signal for the ETA baseline confidence (``c_base``):
    a freshly-verified engine has ~1 sample (low confidence → the baseline is
    given little influence in the segment ETA decay-handoff), rising toward full
    confidence as real renders accumulate.  Cheap COUNT — callers cache it per
    segment so it never runs per progress frame.
    """
    if not engine:
        return 0
    try:
        with _db_lock:
            with get_studio_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT COUNT(*) AS n FROM render_performance_samples WHERE engine = ?",
                    (engine,),
                )
                row = cursor.fetchone()
                if row is None:
                    return 0
                value = row["n"] if hasattr(row, "keys") else row[0]
                return max(0, int(value or 0))
    except Exception:
        logger.debug("Failed to count render samples for engine %s", engine, exc_info=True)
        return 0


def delete_render_samples_for_engine(engine: str) -> int:
    """Delete all render samples recorded for a specific engine."""
    if not engine:
        return 0

    with _db_lock:
        with get_studio_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM render_performance_samples WHERE engine = ?", (engine,))
            conn.commit()
            return max(0, int(cursor.rowcount or 0))


def reset_engine_calibration_history(engine_id: str, model: Optional[str] = None) -> int:
    """Delete render performance samples from studio.db for the selected scope."""
    if not engine_id:
        return 0
    with _db_lock:
        with get_studio_connection() as conn:
            cursor = conn.cursor()
            if model:
                cursor.execute(
                    "DELETE FROM render_performance_samples WHERE engine = ? AND tts_model = ?",
                    (engine_id, _normalize_tts_model(model)),
                )
            else:
                cursor.execute(
                    "DELETE FROM render_performance_samples WHERE engine = ?",
                    (engine_id,),
                )
            conn.commit()
            return max(0, int(cursor.rowcount or 0))


def _normalize_tts_model(tts_model: Optional[str]) -> str | None:
    if tts_model is None:
        return None
    normalized = str(tts_model).strip()
    return normalized or None


def expected_model_load_seconds(engine: str, tts_model: str | None = None) -> float | None:
    """Return trimmed-mean expected cold-load seconds for engine/model from history.

    Cold-vs-warm heuristic: samples where model_load_seconds < 1.0 are treated
    as warm reuse and excluded. Returns None when no cold-load samples exist —
    the caller must not inject a load term.
    """
    if not engine:
        return None
    try:
        normalized_model = _normalize_tts_model(tts_model)
        with _db_lock:
            with get_studio_connection() as conn:
                cursor = conn.cursor()
                if normalized_model:
                    cursor.execute(
                        """
                        SELECT model_load_seconds FROM render_performance_samples
                        WHERE engine = ?
                        AND model_load_seconds >= 1.0
                        AND (tts_model = ? OR tts_model IS NULL)
                        """,
                        (engine, normalized_model),
                    )
                else:
                    cursor.execute(
                        """
                        SELECT model_load_seconds FROM render_performance_samples
                        WHERE engine = ?
                        AND model_load_seconds >= 1.0
                        """,
                        (engine,),
                    )
                rows = cursor.fetchall()
        values = [float(row[0]) for row in rows if row[0] is not None]
        if not values:
            return None
        from app.orchestration.scheduler.eta import _trimmed_mean  # noqa: PLC0415
        return round(_trimmed_mean(values, fallback=sum(values) / len(values)), 2)
    except Exception:
        logger.debug("expected_model_load_seconds(%s): query failed", engine, exc_info=True)
        return None


def _read_stats_reset_at(cursor) -> float | None:
    _ensure_settings_table(cursor)
    cursor.execute("SELECT value FROM settings WHERE key = ?", (_STATS_RESET_KEY,))
    row = cursor.fetchone()
    if not row:
        return None
    value = row["value"] if hasattr(row, "keys") else row[0]
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def reset_render_stats() -> Dict[str, Any]:
    """Set a new baseline so future render stats start counting from now."""
    now = time.time()
    with _db_lock:
        with get_studio_connection() as conn:
            cursor = conn.cursor()
            _ensure_settings_table(cursor)
            cursor.execute(
                """
                INSERT INTO settings (key, value)
                VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (_STATS_RESET_KEY, str(now)),
            )
            conn.commit()
    return get_render_stats()

def apply_performance_retention_policy():
    """
    Retention policy:
    - Keep all samples from the last 30 days.
    - Always keep the newest 100 samples of each engine and model, even if
      older than 30 days. Calibration reads each engine's own newest 100 rows
      (#609), so a busy engine must never delete an idle engine's rows (#612).
    - Hard-delete samples older than 180 days no matter what.
    """
    now = time.time()
    day_30_ago = now - (30 * 86400)
    day_180_ago = now - (180 * 86400)

    try:
        with _db_lock:
            conn = get_studio_connection()
            try:
                cursor = conn.cursor()

                # 1. Hard-delete samples older than 180 days NO MATTER WHAT
                cursor.execute("DELETE FROM render_performance_samples WHERE completed_at < ?", (day_180_ago,))

                # 2. Delete samples older than 30 days that are NOT among the
                # newest 100 of their own engine and model. A row with no model
                # is its own partition, as calibration reads it (#609, #612).
                cursor.execute("""
                    DELETE FROM render_performance_samples
                    WHERE completed_at < ?
                    AND id NOT IN (
                        SELECT id FROM (
                            SELECT id, ROW_NUMBER() OVER (
                                PARTITION BY engine, tts_model
                                ORDER BY completed_at DESC, id DESC
                            ) AS newest_rank
                            FROM render_performance_samples
                        )
                        WHERE newest_rank <= 100
                    )
                """, (day_30_ago,))

                conn.commit()
            finally:
                conn.close()
    except Exception:
        logger.warning("Failed to apply performance retention policy", exc_info=True)

def get_render_history(
    limit: int = 100,
    *,
    engine: Optional[str] = None,
    tts_models: Optional[List[str]] = None,
    include_null_model: bool = False,
) -> List[Dict[str, Any]]:
    """
    Retrieves render history ordered chronologically (oldest to newest).

    With ``engine`` set, only that engine's rows count toward ``limit``, so a
    long render on another engine can never push them out of the window
    (#609). ``tts_models`` and ``include_null_model`` then narrow it to the
    rows whose model matches (a row with no model when ``include_null_model``).
    """
    where = ""
    params: list[Any] = []
    if engine is not None:
        model_terms: list[str] = []
        models = [m for m in (tts_models or []) if m]
        if models:
            model_terms.append(f"tts_model IN ({', '.join('?' for _ in models)})")
            params.extend(models)
        if include_null_model:
            model_terms.append("tts_model IS NULL")
        if not model_terms:
            return []
        where = f"WHERE engine = ? AND ({' OR '.join(model_terms)})"
        params.insert(0, engine)
    try:
        with _db_lock:
            with get_studio_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(f"""
                    SELECT * FROM render_performance_samples
                    {where}
                    ORDER BY completed_at DESC
                    LIMIT ?
                """, (*params, limit))
                rows = cursor.fetchall()
                # Existing consumers expect chronological order (oldest -> newest)
                return [dict(row) for row in reversed(rows)]
    except Exception:
        logger.warning("Failed to retrieve render history", exc_info=True)
        return []


# An engine's self-check is timed for calibration, but it is not audio the
# person made, so the production tally leaves it out.
_PRODUCTION_SAMPLE = "COALESCE(sample_type, '') != 'verification'"

def get_render_stats() -> Dict[str, Any]:
    """Summarize render history for the About page and diagnostics."""
    try:
        with _db_lock:
            with get_studio_connection() as conn:
                cursor = conn.cursor()
                reset_at = _read_stats_reset_at(cursor)
                if reset_at is None:
                    cursor.execute("SELECT MIN(completed_at) AS earliest_completed_at FROM render_performance_samples WHERE " + _PRODUCTION_SAMPLE)
                    reset_row = dict(cursor.fetchone() or {})
                    reset_at = float(reset_row.get("earliest_completed_at") or time.time())

                cursor.execute(
                    f"""
                    SELECT
                        COUNT(*) AS sample_count,
                        COALESCE(SUM(COALESCE(audio_duration_seconds, duration_seconds, 0)), 0) AS audio_duration_seconds,
                        COALESCE(SUM(duration_seconds), 0) AS render_duration_seconds,
                        COALESCE(SUM(chars), 0) AS chars,
                        COALESCE(SUM(COALESCE(word_count, 0)), 0) AS word_count
                    FROM render_performance_samples
                    WHERE completed_at >= ? AND {_PRODUCTION_SAMPLE}
                    """
                    ,
                    (reset_at,)
                )
                summary = dict(cursor.fetchone() or {})
                cursor.execute(
                    f"""
                    SELECT
                        engine,
                        COUNT(*) AS sample_count,
                        COALESCE(SUM(COALESCE(audio_duration_seconds, duration_seconds, 0)), 0) AS audio_duration_seconds,
                        COALESCE(SUM(duration_seconds), 0) AS render_duration_seconds
                    FROM render_performance_samples
                    WHERE completed_at >= ? AND {_PRODUCTION_SAMPLE}
                    GROUP BY engine
                    ORDER BY sample_count DESC, engine ASC
                    """
                    ,
                    (reset_at,)
                )
                by_engine = [dict(row) for row in cursor.fetchall()]
    except Exception:
        logger.warning("Failed to retrieve render stats", exc_info=True)
        summary = {}
        by_engine = []
        reset_at = None

    audio_duration_seconds = float(summary.get("audio_duration_seconds") or 0)
    render_duration_seconds = float(summary.get("render_duration_seconds") or 0)
    reset_dt = datetime.fromtimestamp(reset_at, timezone.utc) if reset_at else None
    return {
        "sample_count": int(summary.get("sample_count") or 0),
        "chars": int(summary.get("chars") or 0),
        "word_count": int(summary.get("word_count") or 0),
        "audio_duration_seconds": audio_duration_seconds,
        "render_duration_seconds": render_duration_seconds,
        "audio_hours_rendered": round(audio_duration_seconds / 3600.0, 2),
        "render_hours_spent": round(render_duration_seconds / 3600.0, 2),
        "since_timestamp": reset_at,
        "since_date": reset_dt.isoformat() if reset_dt else None,
        "by_engine": by_engine,
    }
