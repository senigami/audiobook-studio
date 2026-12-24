"""ETA and duration estimation helpers for the Studio 2.0 TaskOrchestrator."""

from __future__ import annotations

import time
from typing import TYPE_CHECKING, Any, Callable

from app.orchestration.progress.eta import estimate_eta_seconds

if TYPE_CHECKING:
    from app.orchestration.tasks.base import StudioTask, TaskContext


# ---------------------------------------------------------------------------
# Module-level pure functions (monkeypatching the mixin methods delegates here)
# ---------------------------------------------------------------------------

def estimate_task_duration(*, task: StudioTask, context: TaskContext) -> float | None:
    """Estimate render duration without publishing it during preparation."""
    try:
        text = context.payload.get("test_text") or context.payload.get("script_text", "")
        engine_id = context.payload.get("engine_id", "synthesis")
        duration = task.get_expected_duration(text, engine_id)
        return float(duration) if duration else None
    except Exception:
        return None


def duration_to_eta_seconds(duration: float | None) -> int | None:
    """Normalize an optional duration estimate for websocket payloads."""
    if duration is None or duration <= 0:
        return None
    return max(1, int(round(duration)))


def observed_remaining_seconds(
    *,
    started_at: float | None,
    progress: float,
    expected_duration: float | None = None,
) -> int | None:
    """Estimate remaining render time from raw engine progress."""
    if started_at is None or progress <= 0:
        return None
    if progress >= 0.995:
        return 1
    elapsed = max(0.0, time.time() - started_at)
    if elapsed <= 0:
        return None
    extrapolated = elapsed * (1.0 - progress) / progress

    if expected_duration is not None and progress < 0.15:
        alpha = progress / 0.15
        remaining = alpha * extrapolated + (1 - alpha) * expected_duration
    else:
        remaining = extrapolated

    return max(1, int(round(remaining)))


def delegated_chapter_dispatch_eta(
    *,
    groups: list[dict[str, Any]],
    default_engine_id: str,
    done_ids: set[str],
    done_chars_by_id: dict[str, int],
    calibration: Callable[[str], tuple[float | None, float, str | None]],
    cold_load_seconds: Callable[[str, str | None], float | None],
) -> tuple[int, dict[str, float]] | None:
    """Dispatch ETA for a chapter whose engine delegates each line to another (#597).

    A delegation-only engine (Mixed) renders nothing itself and has no speed of
    its own, so each line is costed by the engine it resolved to
    (``group["engine"]``, else the chapter's engine, as ``_fan_out_chapter``
    picks each child's engine) with that engine's own calibration:
    ``calculate_chapter_startup_eta`` over the engine's characters and lines
    still to render, plus its cold-load term, summed over the engines. Done
    lines are subtracted per engine exactly as the single-engine path does.

    Returns ``(eta_seconds, seconds_per_char_by_engine)``, or ``None`` when any
    engine with lines left has no calibrated speed: no countdown is better than
    a guessed one. The per-engine seconds per character weight the live decay,
    so a slow engine's lines count down for as long as they take.
    """
    from app.orchestration.scheduler.eta import calculate_chapter_startup_eta  # noqa: PLC0415

    by_engine: dict[str, list[dict[str, Any]]] = {}
    for group in groups:
        engine_id = str((group or {}).get("engine") or default_engine_id)
        by_engine.setdefault(engine_id, []).append(group or {})

    total_seconds = 0.0
    seconds_per_char: dict[str, float] = {}
    for engine_id, engine_groups in by_engine.items():
        segment_ids = [
            seg.get("id") for group in engine_groups for seg in (group.get("segments") or []) if seg.get("id")
        ]
        total_chars = sum(int(group.get("text_length") or 0) for group in engine_groups)
        done_chars = sum(done_chars_by_id.get(sid, 0) for sid in segment_ids if sid in done_ids)
        chars_remaining = max(0, total_chars - done_chars)
        groups_remaining = sum(
            1
            for group in engine_groups
            if not all(
                seg.get("id") in done_ids for seg in (group.get("segments") or []) if seg.get("id")
            )
        )
        if chars_remaining <= 0 or groups_remaining <= 0:
            continue
        cps, overhead, tts_model = calibration(engine_id)
        if not cps or cps <= 0:
            return None
        total_seconds += calculate_chapter_startup_eta(chars_remaining, cps, groups_remaining, overhead)
        total_seconds += cold_load_seconds(engine_id, tts_model) or 0.0
        seconds_per_char[engine_id] = 1.0 / cps

    if total_seconds <= 0 or not seconds_per_char:
        return None
    return max(1, int(round(total_seconds))), seconds_per_char


def estimate_active_segment_eta_seconds(
    *,
    expected_duration: float | None,
    total_weight: int | float,
    active_weight: int | float,
    active_progress: float,
    started_at: float | None = None,
    calibrated_cps: float | None = None,
) -> int | None:
    """Estimate ETA for the active render group, not the whole chapter."""
    active_total = max(int(active_weight), 0)
    if active_total <= 0:
        return duration_to_eta_seconds(expected_duration)

    progress = max(0.0, min(float(active_progress), 1.0))
    completed_units = max(0, min(int(round(active_total * progress)), active_total))

    baseline_cps = None
    if calibrated_cps is not None:
        baseline_cps = calibrated_cps
    elif expected_duration is not None and expected_duration > 0 and total_weight > 0:
        baseline_cps = float(total_weight) / float(expected_duration)
    # else: no real throughput basis — leave baseline_cps None. estimate_eta_seconds
    # then returns None (no ETA) until the live run yields observed_cps, instead of
    # fabricating a countdown from a hardcoded default rate.

    observed_cps = None
    if started_at is not None and progress > 0:
        elapsed = max(0.0, time.time() - started_at)
        if elapsed > 0:
            observed_cps = (active_total * progress) / elapsed

    return estimate_eta_seconds(
        completed_units=completed_units,
        total_units=active_total,
        observed_cps=observed_cps,
        baseline_cps=baseline_cps,
    )


# ---------------------------------------------------------------------------
# Mixin — delegates to module functions so monkeypatching the mixin works
# ---------------------------------------------------------------------------

class OrchestratorEtaMixin:
    """ETA and duration estimation mixin for TaskOrchestrator."""

    def _estimate_task_duration(self, *, task: StudioTask, context: TaskContext) -> float | None:
        return estimate_task_duration(task=task, context=context)

    @staticmethod
    def _duration_to_eta_seconds(duration: float | None) -> int | None:
        return duration_to_eta_seconds(duration)

    @staticmethod
    def _observed_remaining_seconds(
        *,
        started_at: float | None,
        progress: float,
        expected_duration: float | None = None,
    ) -> int | None:
        return observed_remaining_seconds(
            started_at=started_at,
            progress=progress,
            expected_duration=expected_duration,
        )

    @staticmethod
    def _estimate_active_segment_eta_seconds(
        *,
        expected_duration: float | None,
        total_weight: int | float,
        active_weight: int | float,
        active_progress: float,
        started_at: float | None = None,
        calibrated_cps: float | None = None,
    ) -> int | None:
        return estimate_active_segment_eta_seconds(
            expected_duration=expected_duration,
            total_weight=total_weight,
            active_weight=active_weight,
            active_progress=active_progress,
            started_at=started_at,
            calibrated_cps=calibrated_cps,
        )
