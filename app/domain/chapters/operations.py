from __future__ import annotations
import re
import time
import uuid
from contextlib import nullcontext
from collections.abc import Callable, Mapping, Sequence
from typing import Any, Literal

from app.db.core import _db_lock, get_connection
from app.db.chapters_helpers import normalize_line_endings
from app.db.segment_realign import realign_if_drifted, rows_drifted, same_place
from app.db.segments import get_chapter_segments, sync_chapter_segments, segment_text_hash
from app.db.chapter_locks import chapter_lock
from app.db.chapter_notes import move_notes_to_line
from app.db.segment_tombstones import write_tombstone
from app.db.segment_contiguity import assert_chapter_contiguity
from app.engines.behavior import get_text_chunk_limit
from app.engines.voice_engines import resolve_profile_engine
from app.utils.render_trace import trace
from app.utils.text.textops import compute_chapter_metrics
from . import helpers, speaker_record
from .performance_schema import decode_performance_data, encode_performance_data
from .row_batch import RowBatch


class MergeChunkLimitExceeded(Exception):
    """#232 Task 006 (frontier-tier N6): raised when a manual merge in
    ``compact_script_view`` would produce a row whose combined text exceeds
    the target engine's ``text_chunk_limit`` -- refused rather than silently
    producing an oversized render unit. Contingent on Task 005b's
    row-creation-time grouping, which is what makes a ``chapter_segments``
    row the actual render unit this limit protects."""

    def __init__(self, left_id: str, right_id: str, combined_length: int, limit: int):
        super().__init__(
            f"Merging segments {left_id!r} and {right_id!r} would produce a "
            f"{combined_length}-character segment, exceeding the engine's "
            f"{limit}-character chunk limit."
        )
        self.left_id = left_id
        self.right_id = right_id
        self.combined_length = combined_length
        self.limit = limit


def _has_render_block_columns(conn) -> bool:
    """Whether the schema-level start_offset/end_offset/text_hash columns
    exist at all (#232 migration 001). Mirrors the same PRAGMA-based
    detection ``sync_chapter_segments`` uses, so both call sites agree on
    what "the new schema" means."""
    return "text_hash" in {row[1] for row in conn.execute("PRAGMA table_info(chapter_segments)")}


def _has_render_epoch_column(conn) -> bool:
    return "render_epoch" in {row[1] for row in conn.execute("PRAGMA table_info(chapters)")}

def get_script_view_payload(chapter_id: str) -> dict[str, Any]:
    """Build the Phase 7 Script View read model payload for a chapter."""
    from app.utils.text.textops import sanitize_text
    from . import facade

    with _db_lock:
        with get_connection() as conn:
            chapter_row = helpers._load_chapter_row(conn, chapter_id)
            if chapter_row is None:
                raise KeyError(f"Chapter not found: {chapter_id}")
            segment_rows = helpers._load_segment_rows(conn, chapter_id)

    spans = []
    paragraphs = []
    current_paragraph_span_ids = []

    for index, row in enumerate(segment_rows):
        text = str(row.get("text_content") or "")
        sanitized = helpers._clean_optional_text(row.get("sanitized_text"))
        if sanitized is None:
            sanitized = sanitize_text(text)

        span_id = str(row["id"])
        span_payload = {
            "id": span_id,
            "paragraph_id": f"p_{span_id}",  # Placeholder
            "order_index": row.get("segment_order", index),
            "text": text,
            "sanitized_text": sanitized,
            "character_id": helpers._clean_optional_text(row.get("character_id")),
            "speaker_profile_name": helpers._resolved_speaker_profile_name(row),
            "status": helpers._normalize_segment_status(row.get("audio_status")),
            "audio_file_path": helpers._clean_optional_text(row.get("audio_file_path")),
            "audio_generated_at": row.get("audio_generated_at"),
            "char_count": len(text),
            "sanitized_char_count": len(sanitized),
            "performance_data": decode_performance_data(row.get("performance_data")),
            "basis": speaker_record.stored_basis(row.get("speaker_basis")) or "",
            "needs_review": speaker_record.needs_review(row),
        }
        spans.append(span_payload)
        current_paragraph_span_ids.append(span_id)

        if helpers._segment_contains_paragraph_break(row):
            p_id = f"para_{current_paragraph_span_ids[0]}"
            paragraphs.append({"id": p_id, "span_ids": current_paragraph_span_ids})
            current_paragraph_span_ids = []

    if current_paragraph_span_ids:
        p_id = f"para_{current_paragraph_span_ids[0]}"
        paragraphs.append({"id": p_id, "span_ids": current_paragraph_span_ids})

    # Group spans into compatible render batches
    chunk_cache = {}

    render_batches = []
    current_batch_spans = []
    current_batch_len = 0
    prev_sig = None

    for span in spans:
        sig = (span["character_id"], span["speaker_profile_name"])
        span_len = span["sanitized_char_count"]

        if sig not in chunk_cache:
            eid = helpers._resolve_engine_from_profile(span["speaker_profile_name"])
            from app.engines.behavior import get_text_chunk_limit
            chunk_cache[sig] = get_text_chunk_limit(eid)

        chunk_limit = chunk_cache[sig]

        if current_batch_spans:
            if sig != prev_sig or (current_batch_len + span_len > chunk_limit):
                render_batches.append(
                    _build_script_batch(
                        chapter_id=chapter_id,
                        spans=current_batch_spans,
                        order_index=len(render_batches),
                        project_id=chapter_row["project_id"],
                    )
                )
                current_batch_spans = []
                current_batch_len = 0

        current_batch_spans.append(span)
        current_batch_len += span_len
        prev_sig = sig

    if current_batch_spans:
        render_batches.append(
            _build_script_batch(
                chapter_id=chapter_id,
                spans=current_batch_spans,
                order_index=len(render_batches),
                project_id=chapter_row["project_id"],
            )
        )

    trace(
        "chapter.script_view_payload",
        chapter_id=chapter_id,
        span_count=len(spans),
        paragraph_count=len(paragraphs),
        render_batch_count=len(render_batches),
        audio_group_count=len(render_batches),
    )

    return {
        "chapter_id": chapter_id,
        "base_revision_id": helpers._build_base_revision_id(chapter_row, segment_rows),
        "paragraphs": paragraphs,
        "spans": spans,
        "render_batches": render_batches,
        "audio_groups": render_batches,
    }


def _build_script_batch(
    *, chapter_id: str, spans: Sequence[Mapping[str, Any]], order_index: int, project_id: str | None = None
) -> dict[str, Any]:
    span_ids = [str(span["id"]) for span in spans]
    status = helpers._aggregate_status([span.get("status") for span in spans])

    audio_file_path = None
    for span in spans:
        if span.get("audio_file_path"):
            audio_file_path = span["audio_file_path"]
            break

    asset_url = None
    if audio_file_path and project_id:
        # Construct V2 asset URL: /api/projects/{pid}/chapters/{cid}/assets/segment/{filename}
        asset_url = f"/api/projects/{project_id}/chapters/{chapter_id}/assets/segment/{audio_file_path}"

    return {
        "id": helpers._stable_batch_id(chapter_id=chapter_id, block_ids=span_ids, order_index=order_index),
        "span_ids": span_ids,
        "segment_ids": span_ids, # In script view, span_ids ARE segment_ids
        "status": status,
        "audio_file_path": audio_file_path,
        "asset_url": asset_url,
        "order_index": order_index,
        "estimated_work_weight": sum(span.get("sanitized_char_count", 0) for span in spans),
    }


def save_script_assignments(
    chapter_id: str,
    *,
    assignments: Sequence[Mapping[str, Any]],
    range_assignments: Sequence[Mapping[str, Any]] = None,
    base_revision_id: str | None = None,
    on_commit: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Apply speaker assignments to script spans and return the refreshed read model.

    ``on_commit`` runs once the save is in the database: anything raised after that
    (the read back) did not undo it.
    """

    # Validate every performance_data up front so a bad entry rejects the
    # whole request before any range split has touched a row.
    for entry in [*assignments, *(range_assignments or [])]:
        if "performance_data" in entry:
            encode_performance_data(entry["performance_data"])

    # Before the lock: the limit comes from engine settings, which take the
    # state lock. Asking while holding _db_lock can deadlock the server.
    range_limits = [_range_text_limit(entry) for entry in (range_assignments or [])]
    flat_limits = [_range_text_limit(entry) for entry in assignments]

    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            chapter_row = helpers._load_chapter_row(conn, chapter_id)
            if chapter_row is None:
                raise KeyError(f"Chapter not found: {chapter_id}")

            current_segments = helpers._load_segment_rows(conn, chapter_id)
            current_base_revision_id = helpers._build_base_revision_id(chapter_row, current_segments)
            if base_revision_id and base_revision_id != current_base_revision_id:
                raise helpers.RevisionMismatch(current_base_revision_id, base_revision_id)

            # A range is split by position, so the rows must match the text.
            if range_assignments:
                seen = {s["id"]: s.get("text_content") or "" for s in current_segments}
                realign_if_drifted(conn, chapter_id)
                now = {s["id"]: s.get("text_content") or "" for s in helpers._load_segment_rows(conn, chapter_id)}
                range_assignments = [_same_range(entry, seen, now) for entry in range_assignments]

            # One lock and one commit for the whole save: an error anywhere
            # leaves every line as it was.
            with chapter_lock(conn, chapter_id, held_by="save_script_assignments"):
                batch = RowBatch(conn, chapter_id)

                for range_req, text_limit in zip(range_assignments or [], range_limits):
                    _apply_range_assignment(conn, chapter_id, range_req, text_limit, batch)

                # performance_data is written only when the entry carries the key:
                # painting a voice must not wipe a cue already on the line, while
                # an explicit null clears it. Validated before any row is touched.
                flat_assignments: list[tuple[str | None, str | None, int, str | None, str]] = []
                records: dict[str, tuple[str | None, int]] = {}
                rows_now = {str(s["id"]): s for s in helpers._load_segment_rows(conn, chapter_id)}
                for entry in assignments:
                    char_id = helpers._clean_optional_text(entry.get("character_id"))
                    prof_name = helpers._clean_optional_text(entry.get("speaker_profile_name"))
                    write_perf = 1 if "performance_data" in entry else 0
                    perf_json = encode_performance_data(entry.get("performance_data")) if write_perf else None
                    span_ids = entry.get("span_ids") or []
                    for sid in span_ids:
                        row = rows_now.get(str(sid))
                        if row is None:
                            continue
                        if speaker_record.is_protected(entry, row):
                            # A person chose this line: keep their speaker and their cue.
                            flat_assignments.append(
                                (row.get("character_id"), row.get("speaker_profile_name"), 0, None, str(sid))
                            )
                            continue
                        basis, review = speaker_record.record_for(
                            entry, row, (char_id, prof_name),
                            spoken=speaker_record.is_spoken(perf_json if write_perf else row.get("performance_data")),
                        )
                        records[str(sid)] = (basis, review)
                        flat_assignments.append((char_id, prof_name, write_perf, perf_json, str(sid)))
                        # A later entry for the same line is judged against this one.
                        rows_now[str(sid)] = {
                            **row, "character_id": char_id, "speaker_profile_name": prof_name,
                            "speaker_basis": basis, "needs_review": review,
                            **({"performance_data": perf_json} if write_perf else {}),
                        }

                # Collect the stale audio paths for segments whose voice is actually
                # changing (audio_status='done' AND different character/profile) so we
                # can delete those files from disk after the lock is released.
                repainted = _rows_repainted(conn, chapter_id, flat_assignments)
                stale_segment_ids: list[str] = []
                stale_audio_files: list[str] = []
                if flat_assignments:
                    span_id_list = [sid for *_, sid in flat_assignments]
                    current_map = {}
                    # In batches: SQLite limits how many values one statement binds.
                    for first in range(0, len(span_id_list), 900):
                        chunk = span_id_list[first:first + 900]
                        placeholders = ",".join("?" * len(chunk))
                        cursor.execute(
                            f"""
                            SELECT id, character_id, speaker_profile_name, performance_data, audio_file_path
                            FROM chapter_segments
                            WHERE id IN ({placeholders}) AND chapter_id = ? AND audio_status = 'done'
                            """,
                            chunk + [chapter_id],
                        )
                        current_map.update({row["id"]: dict(row) for row in cursor.fetchall()})
                    for new_char_id, new_prof_name, write_perf, perf_json, sid in flat_assignments:
                        cur = current_map.get(sid)
                        if cur is None:
                            continue
                        cur_char = cur["character_id"]
                        cur_prof = cur["speaker_profile_name"] or ""
                        new_prof = new_prof_name or ""
                        perf_changed = bool(write_perf) and cur["performance_data"] != perf_json
                        if cur_char != new_char_id or cur_prof != new_prof or perf_changed:
                            stale_segment_ids.append(sid)
                            if cur["audio_file_path"]:
                                stale_audio_files.append(cur["audio_file_path"])

                cursor.executemany(
                        """
                        UPDATE chapter_segments
                        SET character_id = ?,
                            speaker_profile_name = ?,
                            performance_data = CASE WHEN ? THEN ? ELSE performance_data END,
                            audio_status = CASE
                                WHEN audio_status = 'done' AND (character_id IS NOT ? OR IFNULL(speaker_profile_name, '') IS NOT IFNULL(?, '') OR (? AND performance_data IS NOT ?)) THEN 'unprocessed'
                                ELSE audio_status
                            END,
                            audio_file_path = CASE
                                WHEN audio_status = 'done' AND (character_id IS NOT ? OR IFNULL(speaker_profile_name, '') IS NOT IFNULL(?, '') OR (? AND performance_data IS NOT ?)) THEN NULL
                                ELSE audio_file_path
                            END,
                            audio_generated_at = CASE
                                WHEN audio_status = 'done' AND (character_id IS NOT ? OR IFNULL(speaker_profile_name, '') IS NOT IFNULL(?, '') OR (? AND performance_data IS NOT ?)) THEN NULL
                                ELSE audio_generated_at
                            END
                        WHERE id = ? AND chapter_id = ?
                        """,
                        [
                            (
                                char_id, prof_name, write_perf, perf_json,
                                char_id, prof_name, write_perf, perf_json,
                                char_id, prof_name, write_perf, perf_json,
                                char_id, prof_name, write_perf, perf_json,
                                span_id, chapter_id,
                            )
                            for char_id, prof_name, write_perf, perf_json, span_id in flat_assignments
                        ],
                    )

                # Written apart from the statement above: a changed record alone
                # never touches a line's audio.
                if records and speaker_record.has_columns(conn):
                    cursor.executemany(
                        "UPDATE chapter_segments SET speaker_basis = ?, needs_review = ? WHERE id = ? AND chapter_id = ?",
                        [(basis, review, sid, chapter_id) for sid, (basis, review) in records.items()],
                    )

                if stale_segment_ids:
                    # The chapter audio no longer matches its lines: mark it stale
                    # the way a text edit does, and keep the file until a new
                    # render replaces it (#527). Deleting it here lost a finished
                    # chapter on one repainted line, with nothing to undo.
                    cursor.execute(
                        """
                        UPDATE chapters
                           SET text_last_modified = ?,
                               audio_status = CASE WHEN audio_status = 'done' THEN 'unprocessed' ELSE audio_status END
                         WHERE id = ?
                        """,
                        (time.time(), chapter_id),
                    )

                # A sentence painted back to one voice becomes one line again. Not
                # when the rows don't match the text: the merge would refuse, after
                # the paint was saved.
                can_join = bool(repainted) and not rows_drifted(conn, chapter_id)
                for entry, text_limit in zip(assignments if can_join else [], flat_limits):
                    ids = [str(sid) for sid in entry.get("span_ids") or [] if str(sid) in repainted]
                    if ids:
                        _join_painted_words(conn, chapter_id, ids, text_limit, batch)

                batch.finish(has_epoch=_has_render_epoch_column(conn))
                conn.commit()
                if on_commit:
                    on_commit()

            project_id = chapter_row.get("project_id")

    # Delete the repainted lines' stale audio outside the lock; the chapter
    # files stay (remove_superseded_chapter_audio drops them after a re-render).
    if stale_segment_ids and project_id:
        try:
            from app.db.chapters_cleanup import cleanup_chapter_audio_files
            cleanup_chapter_audio_files(
                project_id,
                chapter_id,
                stale_segment_ids,
                explicit_files=stale_audio_files or None,
                delete_chapter_outputs=False,
            )
        except Exception:
            import logging
            logging.getLogger(__name__).warning(
                "Failed to clean up chapter audio after script assignment change",
                exc_info=True,
            )

    return get_script_view_payload(chapter_id)


def get_resync_preview(chapter_id: str, new_text: str) -> dict[str, Any]:
    """Calculates the impact of a source text resync without modifying the database.

    Aligns at RENDER-BLOCK grain via align_render_blocks -- the same function
    sync_chapter_segments commits with -- so the preview cannot disagree with the save.
    Aligning at sentence grain here instead reports every multi-sentence row as lost,
    because align_segments matches fresh sentences to rows by their neighbours (see
    segment_alignment.py) and a whole row never equals one sentence. Remains a pure
    read: no DB writes.
    """
    from app.db.nlp import split_into_sentences
    from app.db.segment_alignment import align_render_blocks

    with get_connection() as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT s.*, c.name as character_name
            FROM chapter_segments s
            LEFT JOIN characters c ON s.character_id = c.id
            WHERE s.chapter_id = ?
            ORDER BY s.segment_order ASC
            """,
            (chapter_id,),
        )
        existing = [dict(row) for row in cursor.fetchall()]

    # Compare as the save will: it stores LF line endings only.
    for row in existing:
        row["text_content"] = normalize_line_endings(row.get("text_content") or "")
        row.pop("text_hash", None)
    new_sentences = split_into_sentences(normalize_line_endings(new_text))
    total_old = len(existing)

    alignment = align_render_blocks(existing, new_sentences)
    existing_by_id = {row["id"]: row for row in existing}

    # A row survives unless its outcome is "deleted". A split keeps the original id on
    # one piece, so the assignment travels with it and is not a loss.
    preserved_count = 0
    lost_assignments_count = 0
    affected_character_names = set()
    surviving_rows = 0
    lost_assignments: list[dict[str, str]] = []
    changed_lines: list[dict[str, str]] = []
    unchanged_lines_count = 0
    for outcome in alignment.outcomes:
        row = existing_by_id.get(outcome.row_id)
        if row is None:
            continue
        if outcome.kind == "deleted":
            if row.get("character_id"):
                lost_assignments_count += 1
                affected_character_names.add(row.get("character_name") or "Unknown")
                lost_assignments.append(_lost_assignment(row))
            continue
        # Unchanged and re-homed rows carry the same text hash, so their audio
        # stays; a split invalidates every piece (no partial reuse), and those
        # pieces are what the commit re-renders.
        if outcome.kind == "split" and outcome.pieces:
            changed_lines.extend({"text": piece.text_content, "kind": "edited"} for piece in outcome.pieces)
        else:
            unchanged_lines_count += 1
        surviving_rows += len(outcome.pieces) if outcome.kind == "split" and outcome.pieces else 1
        if row.get("character_id"):
            preserved_count += 1

    # An existing row with no outcome at all would be placed by nothing and therefore
    # dropped by the save. Count it as lost: under-reporting loss is the one direction
    # this preview must never fail in.
    accounted = {o.row_id for o in alignment.outcomes}
    for rid, row in existing_by_id.items():
        if rid not in accounted and row.get("character_id"):
            lost_assignments_count += 1
            affected_character_names.add(row.get("character_name") or "Unknown")
            lost_assignments.append(_lost_assignment(row))

    # Fresh sentences no surviving row covers become new rows to render.
    changed_lines.extend({"text": new_sentences[i], "kind": "new"} for i in sorted(alignment.new_sentence_indices))

    total_new = surviving_rows + _count_new_rows(alignment.new_sentence_indices, new_sentences, bool(existing))

    # is_destructive is keyed purely to actual assignment loss (RC-1 fix, Task 5 follow-up
    # -- code review independently found the same bug): the old
    # `total_new < total_old` row-count heuristic was a valid proxy for "something got
    # destroyed" BEFORE shared alignment existed, since a legitimate manual split had no way
    # to shrink the row count while preserving assignments. Now a preserved multi-row
    # fragment run legitimately maps to one fresh sentence, so total_new < total_old on its
    # own no longer implies loss -- it produced a contradictory UI (a destructive-resync
    # warning directly above "all assignments preserved"). Row-count shrinkage with zero
    # actual assignment loss is not destructive in the sense this function's fields describe.
    return {
        "total_segments_before": total_old,
        "total_segments_after": total_new,
        "preserved_assignments_count": preserved_count,
        "lost_assignments_count": lost_assignments_count,
        "affected_character_names": sorted(list(affected_character_names)),
        "is_destructive": lost_assignments_count > 0,
        "lost_assignments": lost_assignments,
        "changed_lines": changed_lines,
        "changed_lines_count": len(changed_lines),
        "unchanged_lines_count": unchanged_lines_count,
    }


def _lost_assignment(row: dict[str, Any]) -> dict[str, str]:
    """One line that loses its voice: its id, its text and its old character."""
    return {
        "segment_id": row["id"],
        "text": (row.get("text_content") or "").strip(),
        "character_name": row.get("character_name") or "Unknown",
    }


def _count_new_rows(
    new_sentence_indices: Sequence[int], sentences: Sequence[str], should_group: bool
) -> int:
    """How many rows sync_chapter_segments will create for the leftover fresh sentences.

    Mirrors that function's step 3 exactly: contiguous runs, grouped by
    build_chunk_groups' chunk-limit rule, except on a chapter's first-ever import
    (should_group False) where one row per sentence is kept for the casting workflow.
    Counting sentences instead would overstate the post-sync row count.
    """
    remaining = sorted(new_sentence_indices)
    if not remaining:
        return 0
    if not should_group:
        return len(remaining)

    from app.domain.chunk_groups import build_chunk_groups  # noqa: PLC0415 -- import cycle

    total = 0
    i = 0
    while i < len(remaining):
        j = i
        while j + 1 < len(remaining) and remaining[j + 1] == remaining[j] + 1:
            j += 1
        run = remaining[i: j + 1]
        fake_segments = [
            {"text_content": sentences[k], "character_id": None, "speaker_profile_name": None}
            for k in run
        ]
        total += len(build_chunk_groups(fake_segments, default_profile=None))
        i = j + 1
    return total


def _plan_script_view_merges(segments: Sequence[Mapping[str, Any]]) -> list[dict]:
    """Pure, DB-free planning pass mirroring ``compact_script_view``'s merge
    decision exactly (#232 Task 006), so every planned merge's combined
    length can be checked against the target engine's chunk limit BEFORE any
    write happens. This split matters: ``chapter_lock``'s release step opens
    its own ``BEGIN IMMEDIATE`` when the protected ``with`` block exits, which
    raises ``sqlite3.OperationalError`` if a write from this operation is
    still uncommitted at that point (see Task 004's contract) -- so a merge
    that must be refused has to be discovered here, before any SQL runs, not
    mid-execution."""
    segs = [dict(s) for s in segments]
    merges: list[dict] = []
    i = 0
    while i < len(segs) - 1:
        s1, s2 = segs[i], segs[i + 1]

        char1 = helpers._clean_optional_text(s1.get("character_id"))
        char2 = helpers._clean_optional_text(s2.get("character_id"))
        prof1 = helpers._resolved_speaker_profile_name(s1)
        prof2 = helpers._resolved_speaker_profile_name(s2)

        is_compatible = (
            char1 == char2
            and prof1 == prof2
            and s1.get("performance_data") == s2.get("performance_data")
            # An unsure line keeps its own row, or the question would be lost.
            and bool(s1.get("needs_review")) == bool(s2.get("needs_review"))
        )
        if is_compatible and helpers._segment_contains_paragraph_break(s1):
            is_compatible = False

        if is_compatible:
            combined_text = (s1.get("text_content") or "") + (s2.get("text_content") or "")
            merges.append({
                "left_id": s1["id"],
                "right_id": s2["id"],
                "combined_text": combined_text,
                "profile_name": prof1,
                "right_order": s2["segment_order"],
                "left_audio_file_path": s1.get("audio_file_path"),
                "right_audio_file_path": s2.get("audio_file_path"),
            })
            s1["text_content"] = combined_text
            for j in range(i + 2, len(segs)):
                segs[j]["segment_order"] -= 1
            segs.pop(i + 1)
        else:
            i += 1
    return merges


def _merge_right_into_left(
    conn, chapter_id: str, m: Mapping[str, Any], has_offsets: bool, batch: RowBatch | None = None
) -> None:
    """Write one planned merge: the left row takes the right row's text and end
    offset, and both rows' audio is dropped. Call inside ``chapter_lock``.
    With a ``batch`` the later rows are moved by it, not here."""
    cursor = conn.cursor()
    left_id, right_id = m["left_id"], m["right_id"]
    if has_offsets:
        left_row = cursor.execute(
            "SELECT start_offset FROM chapter_segments WHERE id = ?", (left_id,)
        ).fetchone()
        right_row = cursor.execute(
            "SELECT end_offset FROM chapter_segments WHERE id = ?", (right_id,)
        ).fetchone()
        merged_end_offset = right_row["end_offset"]
    if speaker_record.has_columns(conn):
        # A person's choice on either half covers the joined line.
        bases = [
            cursor.execute("SELECT speaker_basis FROM chapter_segments WHERE id = ?", (sid,)).fetchone()[0]
            for sid in (left_id, right_id)
        ]
        joined = speaker_record.BASIS_YOU if speaker_record.BASIS_YOU in bases else (
            bases[0] if bases[0] == bases[1] else None
        )
        cursor.execute("UPDATE chapter_segments SET speaker_basis = ? WHERE id = ?", (joined, left_id))
    move_notes_to_line(conn, right_id, left_id)
    # Delete the right row before the left row takes its end_offset: the
    # UNIQUE(chapter_id, end_offset) index checks immediately, so the other
    # order collides.
    cursor.execute("DELETE FROM chapter_segments WHERE id = ?", (right_id,))
    if has_offsets:
        cursor.execute(
            """
            UPDATE chapter_segments
            SET text_content = ?, text_hash = ?, start_offset = ?, end_offset = ?,
                audio_status = 'unprocessed', audio_file_path = NULL, audio_generated_at = NULL
            WHERE id = ?
            """,
            (
                m["combined_text"], segment_text_hash(m["combined_text"]),
                left_row["start_offset"], merged_end_offset, left_id,
            ),
        )
    else:
        cursor.execute(
            """
            UPDATE chapter_segments
            SET text_content = ?, audio_status = 'unprocessed',
                audio_file_path = NULL, audio_generated_at = NULL
            WHERE id = ?
            """,
            (m["combined_text"], left_id),
        )
    if batch is None:
        cursor.execute(
            "UPDATE chapter_segments SET segment_order = segment_order - 1 WHERE chapter_id = ? AND segment_order > ?",
            (chapter_id, m["right_order"]),
        )
    else:
        batch.join(left_id, right_id)
        batch.reshaped = batch.reshaped or has_offsets
    for old_file in (m["left_audio_file_path"], m["right_audio_file_path"]):
        if old_file:
            write_tombstone(conn, chapter_id, old_file)


def compact_script_view(chapter_id: str, base_revision_id: str | None = None) -> dict[str, Any]:
    """Merges adjacent compatible segments and returns refreshed payload.

    #232 Task 006: also maintains start_offset/end_offset/text_hash for the
    merged row (derived from the two halves' own offsets), tombstones both
    invalidated audio files (not only the right segment's,
    but the merge's own UPDATE also nulls the LEFT segment's audio_file_path
    -- confirmed against the code, not assumed), refuses a merge that would
    exceed the target engine's chunk limit, bumps chapters.render_epoch once
    for the whole compaction, and asserts INV-1 -- all inside the
    chapter_lock observability primitive (Task 004).
    """
    # An engine lookup reads settings, which take the state lock, so it is
    # never made under the database lock: plan, release, look up, plan again.
    limits: dict = {}

    def merge_once() -> tuple[bool, set]:
        with _db_lock:
            with get_connection() as conn:
                cursor = conn.cursor()
                chapter_row = helpers._load_chapter_row(conn, chapter_id)
                if chapter_row is None:
                    raise KeyError(f"Chapter not found: {chapter_id}")

                current_segments = helpers._load_segment_rows(conn, chapter_id)
                current_base_revision_id = helpers._build_base_revision_id(chapter_row, current_segments)
                if base_revision_id and base_revision_id != current_base_revision_id:
                    raise helpers.RevisionMismatch(current_base_revision_id, base_revision_id)

                merges = _plan_script_view_merges(current_segments)
                unresolved = {m["profile_name"] for m in merges} - limits.keys()
                if not merges or unresolved:
                    return False, unresolved

                for m in merges:
                    limit = limits[m["profile_name"]]
                    if len(m["combined_text"]) > limit:
                        raise MergeChunkLimitExceeded(m["left_id"], m["right_id"], len(m["combined_text"]), limit)

                # A merge joins rows by position: repair drifted whitespace first.
                realign_if_drifted(conn, chapter_id)
                current_segments = helpers._load_segment_rows(conn, chapter_id)
                merges = _plan_script_view_merges(current_segments)

                # Only maintain offsets/hash/contiguity when every row in the
                # chapter already has real offsets -- i.e. this chapter has been
                # through sync_chapter_segments (Task 005c), the normal
                # create/edit path. A bare pre-migration schema or a row that
                # never went through sync (some older test fixtures) falls back
                # to the pre-Task-006 behavior for this call, exactly as before.
                has_offsets = _has_render_block_columns(conn) and all(
                    s.get("start_offset") is not None and s.get("end_offset") is not None
                    for s in current_segments
                )

                with chapter_lock(conn, chapter_id, held_by="compact_script_view"):
                    for m in merges:
                        _merge_right_into_left(conn, chapter_id, m, has_offsets)

                    if has_offsets:
                        assert_chapter_contiguity(conn, chapter_id)
                        if _has_render_epoch_column(conn):
                            cursor.execute(
                                "UPDATE chapters SET render_epoch = render_epoch + 1 WHERE id = ?",
                                (chapter_id,),
                            )
                    conn.commit()
        return True, set()

    while True:
        merged, unresolved = merge_once()
        if merged or not unresolved:
            return get_script_view_payload(chapter_id)
        for name in unresolved:
            limits[name] = get_text_chunk_limit(resolve_profile_engine(name, "unknown"))


def _same_range(range_req: Mapping[str, Any], seen: Mapping[str, str], now: Mapping[str, str]) -> dict:
    """The range as it was chosen, in the rows' realigned text."""
    moved = dict(range_req)
    for end in ("start", "end"):
        span_id = range_req[f"{end}_span_id"]
        if span_id in seen:
            moved[f"{end}_offset"] = same_place(seen[span_id], now[span_id], range_req[f"{end}_offset"])
    return moved


def _rows_repainted(conn, chapter_id: str, flat_assignments: Sequence[tuple]) -> set[str]:
    """The rows whose voice or performance data these assignments change."""
    now = {
        row["id"]: (row["character_id"], row["speaker_profile_name"] or "", row["performance_data"])
        for row in conn.execute(
            "SELECT id, character_id, speaker_profile_name, performance_data FROM chapter_segments WHERE chapter_id = ?",
            (chapter_id,),
        )
    }
    return {
        sid for char_id, profile, write_perf, perf_json, sid in flat_assignments
        if sid in now and now[sid] != (char_id, profile or "", perf_json if write_perf else now[sid][2])
    }


def _range_text_limit(range_req: Mapping[str, Any]) -> int:
    """How much text the engine behind a range's new voice reads at once."""
    profile = helpers._clean_optional_text(range_req.get("speaker_profile_name"))
    character_id = helpers._clean_optional_text(range_req.get("character_id"))
    if not profile and character_id:
        with get_connection() as conn:
            row = conn.execute(
                "SELECT speaker_profile_name FROM characters WHERE id = ?", (character_id,)
            ).fetchone()
        profile = helpers._clean_optional_text(row["speaker_profile_name"]) if row else None
    return get_text_chunk_limit(resolve_profile_engine(profile, "unknown"))


def _apply_range_assignment(
    conn, chapter_id: str, range_req: Mapping[str, Any], text_limit: int, batch: RowBatch
):
    """Surgically split segments and apply assignment to a character range.

    Part of the caller's transaction, under its ``chapter_lock``.
    """
    cursor = conn.cursor()

    start_span_id = range_req["start_span_id"]
    start_offset = range_req["start_offset"]
    end_span_id = range_req["end_span_id"]
    end_offset = range_req["end_offset"]
    character_id = helpers._clean_optional_text(range_req.get("character_id"))
    speaker_profile_name = helpers._clean_optional_text(range_req.get("speaker_profile_name"))
    write_perf = 1 if "performance_data" in range_req else 0
    perf_json = encode_performance_data(range_req.get("performance_data")) if write_perf else None

    try:
        start_idx = batch.ids.index(start_span_id)
        end_idx = batch.ids.index(end_span_id)
    except ValueError:
        return

    if start_idx > end_idx:
        return

    covered = batch.ids[start_idx : end_idx + 1]
    rows = batch.load(covered)
    added: list[str] = []

    def split(segment_id: str, offset: int) -> str:
        """Split a row and return the id of its second half."""
        _, right_id = _split_segment_at_offset(conn, chapter_id, segment_id, offset, batch)
        if right_id != segment_id:
            added.append(right_id)
        return right_id

    if any(speaker_record.is_protected(range_req, rows[str(sid)]) for sid in covered):
        return

    # A write that only records how a line was decided must not split a line
    # that has audio: the split would throw the audio away.
    record_only = (
        speaker_record.sends_record(range_req)
        and not write_perf
        and all(speaker_record.speaker_of(rows[str(sid)]) == (character_id, speaker_profile_name) for sid in covered)
    )

    assign_ids = []

    if record_only and any(rows[str(sid)].get("audio_file_path") for sid in covered):
        assign_ids = list(covered)
    elif start_span_id == end_span_id:
        cursor.execute("SELECT text_content FROM chapter_segments WHERE id = ?", (start_span_id,))
        row = cursor.fetchone()
        if not row: return
        text = row["text_content"] or ""
        start_offset = _snap_offset_to_word_boundary(text, start_offset, "start")
        end_offset = _snap_offset_to_word_boundary(text, end_offset, "end")
        start_offset, end_offset = _take_blank_edges(text, start_offset, end_offset)

        left_id = start_span_id
        if 0 < end_offset < len(text):
            split(left_id, end_offset)

        if 0 < start_offset < len(text):
            assign_ids = [split(left_id, start_offset)]
        else:
            assign_ids = [left_id]
    else:
        cursor.execute("SELECT text_content FROM chapter_segments WHERE id = ?", (end_span_id,))
        row = cursor.fetchone()
        end_text = row["text_content"] if row else ""
        end_offset = _snap_offset_to_word_boundary(end_text, end_offset, "end")
        _, end_offset = _take_blank_edges(end_text, 0, end_offset)
        if 0 < end_offset < len(end_text):
            split(end_span_id, end_offset)

        cursor.execute("SELECT text_content FROM chapter_segments WHERE id = ?", (start_span_id,))
        row = cursor.fetchone()
        start_text = row["text_content"] if row else ""
        start_offset = _snap_offset_to_word_boundary(start_text, start_offset, "start")
        start_offset, _ = _take_blank_edges(start_text, start_offset, len(start_text))
        target_start_id = start_span_id
        if 0 < start_offset < len(start_text):
            target_start_id = split(start_span_id, start_offset)

        try:
            s_idx = batch.ids.index(target_start_id)
            e_idx = batch.ids.index(end_span_id)
            assign_ids = batch.ids[s_idx : e_idx + 1]
        except ValueError:
            return

    if assign_ids:
        after_split = batch.load([*covered, *added, *assign_ids])
        records = []
        for sid in assign_ids:
            row = after_split[str(sid)]
            basis, review = speaker_record.record_for(
                range_req, row, (character_id, speaker_profile_name),
                spoken=speaker_record.is_spoken(perf_json if write_perf else row.get("performance_data")),
            )
            records.append((basis, review, sid, chapter_id))
        if not record_only:
            cursor.executemany(
                """
                UPDATE chapter_segments
                SET character_id = ?,
                    speaker_profile_name = ?,
                    performance_data = CASE WHEN ? THEN ? ELSE performance_data END,
                    audio_status = 'unprocessed',
                    audio_file_path = NULL,
                    audio_generated_at = NULL
                WHERE id = ? AND chapter_id = ?
                """,
                [(character_id, speaker_profile_name, write_perf, perf_json, sid, chapter_id) for sid in assign_ids]
            )
        if speaker_record.has_columns(conn):
            cursor.executemany(
                "UPDATE chapter_segments SET speaker_basis = ?, needs_review = ? WHERE id = ? AND chapter_id = ?",
                records,
            )
            if character_id or speaker_profile_name:
                # Words left beside the quotation, with no quotation of their
                # own, are narration: nobody needs to decide who says them.
                for sid, row in after_split.items():
                    if sid in {str(a) for a in assign_ids}:
                        continue
                    if not any(mark in (row.get("text_content") or "") for mark in '"\u201c\u201d'):
                        cursor.execute("UPDATE chapter_segments SET needs_review = 0 WHERE id = ?", (sid,))
        _join_painted_words(conn, chapter_id, assign_ids, text_limit, batch, keep_audio=record_only)


_SENTENCE_END = re.compile(r"[.!?\u2026][\"'\u201d\u2019)\]]*\s*$")
_TITLE_BEFORE_A_NAME = re.compile(r"\b(?:Mr|Mrs|Ms|Mx|Dr|Prof|Rev|Fr|Capt|Lt|Sgt|Col|Gen|Hon|St)\.\s*$")


def _join_painted_words(
    conn, chapter_id: str, painted_ids: Sequence[str], text_limit: int, batch: RowBatch, *, keep_audio: bool = False
) -> None:
    """Merge the painted rows with same-voice neighbours in the same sentence.

    A row is what gets recorded, so words painted one at a time would each be
    their own clip. Rows stay apart at a sentence end or line break, when their
    performance data differs, and when the engine could not read them at once.
    ``keep_audio`` also leaves rendered rows apart, since a join drops their audio.
    Part of the caller's transaction, under its ``chapter_lock``.
    """
    has_offsets = _has_render_block_columns(conn) and batch.all_have_offsets()
    painted = {str(sid) for sid in painted_ids}
    # Only pairs with a painted row can join, so only those and their neighbours are read.
    starts = [i for i, sid in enumerate(batch.ids) if sid in painted]
    near = {batch.ids[j] for i in starts for j in (i - 1, i, i + 1) if 0 <= j < len(batch.ids)}
    rows = batch.load(list(near))
    judged = 0  # Pairs before this one are settled: each is judged once, left to right.
    for first_id in [batch.ids[i] for i in starts]:
        if first_id not in batch:
            continue  # already joined into the line before it
        i = max(batch.ids.index(first_id) - 1, judged)
        while i < len(batch.ids) - 1:
            left_id, right_id = batch.ids[i], batch.ids[i + 1]
            if left_id not in painted and right_id not in painted:
                break
            missing = [sid for sid in (left_id, right_id) if sid not in rows]
            if missing:
                rows.update(batch.load(missing))
            left, right = rows[left_id], rows[right_id]
            left_text, right_text = left.get("text_content") or "", right.get("text_content") or ""
            joins = (
                helpers._segment_assignment(left) == helpers._segment_assignment(right)
                and left.get("performance_data") == right.get("performance_data")
                and bool(left.get("needs_review")) == bool(right.get("needs_review"))
                and not helpers._segment_contains_paragraph_break(left)
                and right_text.strip()
                and (left_text[-1:].isspace() or right_text[0].isspace())
                and (not _SENTENCE_END.search(left_text) or _TITLE_BEFORE_A_NAME.search(left_text))
                and len(left_text + right_text) <= text_limit
                and not (keep_audio and (left.get("audio_file_path") or right.get("audio_file_path")))
            )
            if not joins:
                i += 1
                continue
            _merge_right_into_left(conn, chapter_id, {
                "left_id": left_id,
                "right_id": right_id,
                "combined_text": left_text + right_text,
                "left_audio_file_path": left.get("audio_file_path"),
                "right_audio_file_path": right.get("audio_file_path"),
            }, has_offsets, batch)
            painted.add(left_id)
            left["text_content"] = left_text + right_text
            left["audio_file_path"] = None
        judged = i


def _take_blank_edges(text: str, start: int, end: int) -> tuple[int, int]:
    """Widen a range over a blank remainder, so a split never leaves a line of
    only spaces. Such a line keeps the old voice and stops the words around it
    rendering together. A remainder with a line break stays: it ends a paragraph."""
    before, after = text[:start], text[end:]
    if before and not before.strip() and "\n" not in before:
        start = 0
    if after and not after.strip() and "\n" not in after:
        end = len(text)
    return start, end


def _snap_offset_to_word_boundary(text: str, offset: int, boundary: Literal["start", "end"]) -> int:
    """Snap a character offset outward to the nearest word boundary.

    ``boundary`` is ``"start"`` or ``"end"``. Mirrors the identical algorithm in
    ``frontend/src/pages/ChapterEditor/components/ScriptView.tsx``
    (``snapOffsetToWordBoundary``) — keep both in sync if either changes.
    A ``start`` offset landing mid-word snaps backward to the word's start; an
    ``end`` offset landing mid-word snaps forward to the word's end (including
    any trailing punctuation with no space, since punctuation attaches to the
    preceding word per the snapping rule). Offsets already at 0,
    at ``len(text)``, or sitting on a whitespace boundary are returned unchanged.

    Whitespace is Python's ``str.isspace()``; the frontend twin uses JS ``/\\s/``.
    The two definitions differ only at exotic codepoints (e.g. U+FEFF is JS-only,
    U+0085 / U+001C-1F are Python-only). This backend is the authoritative
    enforcement point and always snaps last, so a disagreement can never
    produce a mid-word split; the guarantee is word-level integrity only. A
    disagreement, or an offset sent in the wrong unit, can still shift which
    words a selection covers, dropping a selected word as well as adding one.
    ``offset`` counts Unicode code points (Python string indices); the frontend
    converts its UTF-16 DOM offsets before posting. ``tests/fixtures/
    snap_parity.json`` pins both twins, the divergent codepoints included.
    Don't re-litigate the divergence without changing the design-doc spec
    (which defines both classes literally).
    """
    if offset <= 0 or offset >= len(text):
        return offset
    if text[offset - 1].isspace() or text[offset].isspace():
        return offset
    start = offset
    while start > 0 and not text[start - 1].isspace():
        start -= 1
    end = offset
    while end < len(text) and not text[end].isspace():
        end += 1
    return start if boundary == "start" else end


def _split_segment_at_offset(
    conn, chapter_id: str, segment_id: str, offset: int, batch: RowBatch | None = None
) -> tuple[str, str]:
    """Splits a segment into two parts at a character offset. Returns (left_id, right_id).

    #232 Task 006: also derives start_offset/end_offset for both halves from
    the PARENT row's own offsets (never recomputed from scratch against the
    whole chapter text), maintains text_hash (INV-9), writes a tombstone for
    the parent's invalidated audio (the split always invalidates -- this
    only adds the bookkeeping to that existing behavior), bumps
    chapters.render_epoch, and asserts INV-1 -- all inside the chapter_lock
    observability primitive (Task 004). Offset/hash/epoch/assertion
    maintenance is skipped when the parent row has no start_offset/
    end_offset populated (a bare pre-migration schema, or a row that never
    went through sync_chapter_segments) -- falls back to the pre-Task-006
    behavior for that row, exactly as before.

    With a ``batch`` the split is part of that save's transaction: its caller
    holds the lock, and moves the later rows, checks INV-1, bumps the epoch
    and commits once for the whole save.
    """
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, text_content, segment_order, character_id, speaker_profile_name,
               performance_data, audio_file_path, start_offset, end_offset
        FROM chapter_segments WHERE id = ? AND chapter_id = ?
        """,
        (segment_id, chapter_id),
    )
    seg = cursor.fetchone()
    if not seg: return segment_id, segment_id

    text = seg["text_content"] or ""
    if offset <= 0 or offset >= len(text):
        return segment_id, segment_id

    left_text = text[:offset]
    right_text = text[offset:]

    right_id = f"split_{uuid.uuid4().hex[:12]}"
    order = seg["segment_order"]
    old_audio_file = seg["audio_file_path"]

    has_offsets = (
        _has_render_block_columns(conn)
        and seg["start_offset"] is not None
        and seg["end_offset"] is not None
    )
    if has_offsets:
        split_at = seg["start_offset"] + offset
        left_start, left_end = seg["start_offset"], split_at
        right_start, right_end = split_at, seg["end_offset"]
        left_hash = segment_text_hash(left_text)
        right_hash = segment_text_hash(right_text)

    with nullcontext() if batch else chapter_lock(conn, chapter_id, held_by="split_segment"):
        if has_offsets:
            cursor.execute(
                """
                UPDATE chapter_segments
                SET text_content = ?, text_hash = ?, start_offset = ?, end_offset = ?,
                    audio_status = 'unprocessed', audio_file_path = NULL, audio_generated_at = NULL
                WHERE id = ?
                """,
                (left_text, left_hash, left_start, left_end, segment_id),
            )
        else:
            cursor.execute(
                "UPDATE chapter_segments SET text_content = ?, audio_status = 'unprocessed', audio_file_path = NULL, audio_generated_at = NULL WHERE id = ?",
                (left_text, segment_id)
            )
        if batch is None:
            cursor.execute(
                "UPDATE chapter_segments SET segment_order = segment_order + 1 "
                "WHERE chapter_id = ? AND segment_order > ?",
                (chapter_id, order)
            )
        if has_offsets:
            cursor.execute(
                """
                INSERT INTO chapter_segments (
                    id, chapter_id, segment_order, text_content, text_hash, start_offset, end_offset,
                    character_id, speaker_profile_name, performance_data,
                    audio_status, audio_file_path, audio_generated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    right_id, chapter_id, order + 1, right_text, right_hash, right_start, right_end,
                    seg["character_id"], seg["speaker_profile_name"], seg["performance_data"],
                    "unprocessed", None, None,
                ),
            )
        else:
            cursor.execute(
                """
                INSERT INTO chapter_segments (
                    id, chapter_id, segment_order, text_content, character_id,
                    speaker_profile_name, performance_data, audio_status, audio_file_path, audio_generated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    right_id, chapter_id, order + 1, right_text, seg["character_id"],
                    seg["speaker_profile_name"], seg["performance_data"], "unprocessed", None, None
                )
            )

        if speaker_record.has_columns(conn):
            # Both halves keep how their speaker was decided.
            cursor.execute(
                """
                UPDATE chapter_segments SET (speaker_basis, needs_review) =
                    (SELECT speaker_basis, needs_review FROM chapter_segments WHERE id = ?)
                WHERE id = ?
                """,
                (segment_id, right_id),
            )

        if old_audio_file:
            write_tombstone(conn, chapter_id, old_audio_file)

        if batch is not None:
            batch.split(segment_id, right_id)
            batch.reshaped = batch.reshaped or has_offsets
        else:
            if has_offsets:
                assert_chapter_contiguity(conn, chapter_id)
                if _has_render_epoch_column(conn):
                    cursor.execute(
                        "UPDATE chapters SET render_epoch = render_epoch + 1 WHERE id = ?",
                        (chapter_id,),
                    )
            conn.commit()

    return segment_id, right_id


class SegmentSplitOffsetError(ValueError):
    """The requested split offset would leave one half empty."""


def split_segment(segment_id: str, offset: int) -> dict[str, Any] | None:
    """Split one segment in two at a character offset (Revise's long-line split).

    Reuses ``_split_segment_at_offset`` -- the same primitive Cast's range
    paint uses -- so both halves keep the original's voice and
    performance_data and the original's audio is invalidated and
    tombstoned. Returns ``{"segments": [left, right]}`` in the
    ``get_chapter_segments`` row shape, or None when the segment does not
    exist. Raises ``SegmentSplitOffsetError`` for an offset at either end or
    outside the text; the offset is taken as given, never snapped.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            query = "SELECT chapter_id, text_content FROM chapter_segments WHERE id = ?"
            row = cursor.execute(query, (segment_id,)).fetchone()
            if row is None:
                return None
            chapter_id = row["chapter_id"]

            def check_offset(value: int, text: str) -> None:
                if value <= 0 or value >= len(text):
                    raise SegmentSplitOffsetError(
                        f"Split offset {value} must fall inside the segment text (1 to {len(text) - 1})."
                    )

            def current_text() -> str:
                return cursor.execute(query, (segment_id,)).fetchone()["text_content"] or ""

            # The offset was chosen in the text as it is now, before any repair.
            seen = row["text_content"] or ""
            check_offset(offset, seen)
            realign_if_drifted(
                conn, chapter_id, lambda: check_offset(same_place(seen, current_text(), offset), current_text())
            )
            offset = same_place(seen, current_text(), offset)
            left_id, right_id = _split_segment_at_offset(conn, chapter_id, segment_id, offset)

    by_id = {seg["id"]: seg for seg in get_chapter_segments(chapter_id)}
    return {"segments": [by_id[left_id], by_id[right_id]]}
