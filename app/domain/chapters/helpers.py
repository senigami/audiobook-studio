from __future__ import annotations
import json
import re
from collections.abc import Sequence
from hashlib import sha256
from typing import Any
from pathlib import Path

from app.db.core import get_connection

class RevisionMismatch(Exception):
    """Raised when the caller saves against a stale chapter revision."""

    def __init__(self, expected_revision_id: str, actual_revision_id: str):
        super().__init__(
            f"Base revision mismatch: expected {expected_revision_id}, got {actual_revision_id}"
        )
        self.expected_revision_id = expected_revision_id
        self.actual_revision_id = actual_revision_id


def _load_chapter_row(conn, chapter_id: str) -> dict[str, Any] | None:
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM chapters WHERE id = ?", (chapter_id,))
    row = cursor.fetchone()
    return dict(row) if row else None


def _load_segment_rows(conn, chapter_id: str) -> list[dict[str, Any]]:
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT
            s.*,
            c.speaker_profile_name AS character_speaker_profile_name
        FROM chapter_segments s
        LEFT JOIN characters c ON s.character_id = c.id
        WHERE s.chapter_id = ?
        ORDER BY s.segment_order ASC
        """,
        (chapter_id,),
    )
    return [dict(row) for row in cursor.fetchall()]


def _load_segment_rows_by_id(conn, segment_ids: Sequence[str]) -> dict[str, dict[str, Any]]:
    """``_load_segment_rows``, for the named rows only."""
    wanted = [str(sid) for sid in segment_ids]
    rows: dict[str, dict[str, Any]] = {}
    # In batches: SQLite limits how many values one statement binds.
    for first in range(0, len(wanted), 900):
        batch = wanted[first:first + 900]
        cursor = conn.execute(
            f"""
            SELECT s.*, c.speaker_profile_name AS character_speaker_profile_name
            FROM chapter_segments s
            LEFT JOIN characters c ON s.character_id = c.id
            WHERE s.id IN ({",".join("?" * len(batch))})
            """,
            batch,
        )
        rows.update({str(row["id"]): dict(row) for row in cursor.fetchall()})
    return rows


def _normalize_segment_status(status: Any) -> str:
    s = str(status or "unprocessed").lower()
    if s == "done":
        return "rendered"
    if s == "processing":
        return "rendering"
    if s in {"failed", "error"}:
        return "failed"
    if s in {"queued", "waiting_for_resources", "preparing", "finalizing"}:
        return "queued"
    return "draft"


def _aggregate_status(statuses: Sequence[Any]) -> str:
    normalized = [str(status or "draft") for status in statuses]
    if any(status in {"failed", "error"} for status in normalized):
        return "failed"
    if any(status == "rendering" for status in normalized):
        return "rendering"
    if any(status == "queued" for status in normalized):
        return "queued"
    if all(status == "rendered" for status in normalized):
        return "rendered"
    if any(status == "stale" for status in normalized):
        return "stale"
    if any(status == "needs_review" for status in normalized):
        return "needs_review"
    return "draft"


    return "draft"


def _clean_optional_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _resolved_speaker_profile_name(segment_row: dict[str, Any]) -> str | None:
    return _clean_optional_text(segment_row.get("speaker_profile_name")) or _clean_optional_text(
        segment_row.get("character_speaker_profile_name")
    )


def _segment_assignment(segment_row: dict[str, Any]) -> tuple[str | None, str | None]:
    return (
        _clean_optional_text(segment_row.get("character_id")),
        _resolved_speaker_profile_name(segment_row),
    )


def _segment_contains_paragraph_break(segment_row: dict[str, Any]) -> bool:
    text = str(segment_row.get("text_content") or "")
    return bool(re.search(r"[\r\n]", text))




def _stable_batch_id(*, chapter_id: str, block_ids: Sequence[str], order_index: int) -> str:
    payload = {
        "chapter_id": chapter_id,
        "block_ids": list(block_ids),
        "order_index": order_index,
    }
    digest = sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")).hexdigest()
    return f"batch_{digest[:12]}"


def _revision_segment_entry(row: dict[str, Any]) -> dict[str, Any]:
    entry = {
        "id": row.get("id"),
        "segment_order": row.get("segment_order"),
        "text_content": row.get("text_content"),
        "character_id": row.get("character_id"),
        "speaker_profile_name": _resolved_speaker_profile_name(row),
    }
    # Stage directions and cues are assignment edits too; the key joins the
    # digest only when set so revision ids of unannotated chapters stay
    # identical across the upgrade (no spurious 409 for an open editor).
    if row.get("performance_data"):
        entry["performance_data"] = row["performance_data"]
    # Joins the digest only when set, for the same reason as above.
    if row.get("speaker_basis") or row.get("needs_review"):
        entry["basis"] = row.get("speaker_basis")
        entry["needs_review"] = bool(row.get("needs_review"))
    return entry


def _build_base_revision_id(chapter_row: dict[str, Any], segment_rows: Sequence[dict[str, Any]]) -> str:
    payload = {
        "chapter_id": chapter_row.get("id"),
        "text_content": chapter_row.get("text_content"),
        "text_last_modified": chapter_row.get("text_last_modified"),
        # NOTE: audio_status is deliberately EXCLUDED. The revision id is an
        # optimistic-concurrency token for *assignment* edits (character / profile /
        # segment-set / text). audio_status is volatile render state — it flips when a
        # render completes (and as a side effect of assignment itself), which is not a
        # concurrent assignment edit. Including it produced false "modified by another
        # process" conflicts when reassigning a line whose audio had since rendered.
        "segments": [_revision_segment_entry(row) for row in segment_rows],
    }
    digest = sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")).hexdigest()
    return f"rev_{digest[:16]}"


def _resolve_engine_from_profile(profile_name: str | None) -> str:
    """Resolve the engine ID for a given speaker profile name."""
    from app.db.speakers import get_speaker_settings
    try:
        settings = get_speaker_settings(profile_name or "")
        engine = str(settings.get("engine") or "").strip().lower()
        return engine or "unknown"
    except Exception:
        return "unknown"
