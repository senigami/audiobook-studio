"""Pure guard functions for update_job decision logic.

Each function takes current job fields (a dict) and the incoming updates (a dict)
and returns either an adjusted updates dict or a rejection verdict (bool/None).

No I/O, no locks, no side effects — suitable for direct unit testing.
"""
from __future__ import annotations

from typing import Any, Dict, Optional, Tuple


# ---------------------------------------------------------------------------
# Status priority map (shared with update_job for consistency)
# ---------------------------------------------------------------------------

STATUS_PRIORITY: Dict[Optional[str], int] = {
    "done": 5,
    "failed": 5,
    "cancelled": 5,
    "finalizing": 4,
    "running": 3,
    "preparing": 2,
    "queued": 1,
    "waiting_for_resources": 1,
    None: 0,
}

TERMINAL_STATUSES = frozenset({"done", "failed", "cancelled"})
ACTIVE_STATUSES = frozenset({"queued", "preparing"})


# ---------------------------------------------------------------------------
# 1. Stale-update detection
# ---------------------------------------------------------------------------

def should_drop_terminal_update(current_status: Optional[str], updates: Dict[str, Any], force_broadcast: bool) -> bool:
    """Return True when the update should be silently dropped.

    Updates to jobs already in a terminal state are dropped unless:
    - the incoming status is a reset to an active state (queued/preparing), or
    - ``force_broadcast`` is True and the update carries no status or a
      terminal one.

    ``force_broadcast`` never lifts a terminal job back to running: in-dispatch
    telemetry is forced, and a late frame of it (a log listener still
    registered after the stitch step wrote ``done``) would otherwise put a
    finished chapter back in progress until a restart.
    """
    if current_status not in TERMINAL_STATUSES:
        return False
    incoming_status = updates.get("status")
    if incoming_status in ACTIVE_STATUSES:
        return False
    if force_broadcast:
        return incoming_status is not None and incoming_status not in TERMINAL_STATUSES
    return True


# ---------------------------------------------------------------------------
# 2. Status-regression protection
# ---------------------------------------------------------------------------

def apply_status_regression_guard(
    current_status: Optional[str],
    new_status: str,
    force_broadcast: bool,
) -> Tuple[bool, Optional[str]]:
    """Decide whether a status change should be applied.

    Returns (apply: bool, reason: Optional[str]).
    ``reason`` is a human-readable debug string when blocked.
    """
    if force_broadcast:
        return True, None

    new_p = STATUS_PRIORITY.get(new_status, 0)
    old_p = STATUS_PRIORITY.get(current_status, 0)

    if new_p >= old_p:
        return True, None

    # Allow terminal → queued/preparing (clean-slate reset, spec §3.5)
    if new_status in ACTIVE_STATUSES and current_status in TERMINAL_STATUSES:
        return True, None

    # Block any other regression
    return False, f"regression {current_status!r} -> {new_status!r}"


# ---------------------------------------------------------------------------
# 3. Segment / batch field normalization
# ---------------------------------------------------------------------------

def normalize_segment_fields(j: Dict[str, Any], updates: Dict[str, Any]) -> Dict[str, Any]:
    """Clear segment and batch progress fields when their respective IDs are None.

    Does NOT mutate the inputs; returns a new dict merging updates with the
    normalised overrides.
    """
    result = dict(updates)

    effective_active_seg_id = (
        updates["active_segment_id"] if "active_segment_id" in updates else j.get("active_segment_id")
    )
    if effective_active_seg_id is None:
        result["active_segment_progress"] = 0.0
        result["active_segment_eta_seconds"] = None
        result["active_segment_eta_basis"] = None
        result["active_segment_updated_at"] = None

    effective_active_batch_id = (
        updates["active_render_batch_id"] if "active_render_batch_id" in updates else j.get("active_render_batch_id")
    )
    if effective_active_batch_id is None:
        result["active_render_batch_progress"] = None

    return result


# ---------------------------------------------------------------------------
# 4. Terminal-status ETA cleanup
# ---------------------------------------------------------------------------

def apply_terminal_eta_cleanup(updates: Dict[str, Any], j: Dict[str, Any]) -> Dict[str, Any]:
    """Clear ETA fields when the effective post-update status is terminal.

    Returns a new dict with the ETA fields set to None when applicable.
    """
    result = dict(updates)
    target_status = result.get("status") or j.get("status")
    if target_status in TERMINAL_STATUSES:
        result["eta_seconds"] = None
        result["eta_basis"] = None
        result["estimated_end_at"] = None
        result["eta_updated_at"] = None
    return result


def apply_terminal_segment_map_cleanup(updates: Dict[str, Any], j: Dict[str, Any]) -> Dict[str, Any]:
    """Keep only ``failed`` entries in a finished job's ``active_segments_map``.

    A finished job renders nothing, so a ``preparing`` or ``rendering`` entry it
    still carries is stale: the editor would keep pulsing that line as if it
    were rendering, even after a reload. Failed entries stay; they are outcomes
    the editor offers recovery for. Applies to the map in this update, or to the
    stored map when this update is the one that ends the job.
    """
    target_status = updates.get("status") or j.get("status")
    if target_status not in TERMINAL_STATUSES:
        return updates
    if "active_segments_map" in updates:
        source = updates.get("active_segments_map")
    elif updates.get("status") in TERMINAL_STATUSES:
        source = j.get("active_segments_map")
    else:
        return updates
    if not isinstance(source, dict):
        return updates
    kept = {
        sid: entry for sid, entry in source.items()
        if isinstance(entry, dict) and entry.get("phase") == "failed"
    }
    if len(kept) == len(source):
        return updates
    result = dict(updates)
    result["active_segments_map"] = kept
    return result


# ---------------------------------------------------------------------------
# 5. Terminal-reset detection
# ---------------------------------------------------------------------------

def is_terminal_reset(current_status: Optional[str], updates: Dict[str, Any]) -> bool:
    """Return True when the update transitions a terminal job back to active."""
    return current_status in TERMINAL_STATUSES and updates.get("status") in ACTIVE_STATUSES


# ---------------------------------------------------------------------------
# 7. Deferred-write classification (#529)
# ---------------------------------------------------------------------------

# Fields a running job rewrites on every progress tick. A job update that
# changes only these is kept in memory and written to state.json on a short
# debounce; startup recovery resets them for an interrupted job anyway.
PROGRESS_ONLY_JOB_FIELDS = frozenset({
    "progress",
    "grouped_progress",
    "eta_seconds",
    "eta_basis",
    "estimated_end_at",
    "eta_confidence",
    "eta_updated_at",
    "updated_at",
    "active_segment_id",
    "active_segment_progress",
    "active_segment_eta_seconds",
    "active_segment_eta_basis",
    "active_segment_updated_at",
    "active_segments_map",
    "active_render_batch_id",
    "active_render_batch_progress",
    "active_render_group_index",
    "active_render_group_weight",
    "completed_render_groups",
    "completed_render_weight",
})


def is_progress_only_change(changed_fields) -> bool:
    """True when every changed field is a progress field (deferred write is safe)."""
    return bool(changed_fields) and all(field in PROGRESS_ONLY_JOB_FIELDS for field in changed_fields)
