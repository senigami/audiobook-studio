import json
import time
import uuid
from typing import List, Dict, Any, Optional
from .core import _db_lock, get_connection
from .job_kind import JOB_KINDS, resolve_job_kind
from ..utils.render_trace import trace

ACTIVE_QUEUE_STATUSES = ("queued", "waiting_for_resources", "preparing", "running", "finalizing")
TERMINAL_QUEUE_STATUSES = ("done", "failed", "cancelled")


def _encode_segment_ids(segment_ids: Optional[List[str]]) -> Optional[str]:
    if segment_ids is None:
        return None
    return json.dumps([str(segment_id) for segment_id in segment_ids])


def _decode_segment_ids(raw_value: Any) -> Optional[List[str]]:
    if raw_value in (None, ""):
        return None
    if isinstance(raw_value, list):
        return [str(segment_id) for segment_id in raw_value]
    try:
        decoded = json.loads(str(raw_value))
    except (TypeError, json.JSONDecodeError):
        return None
    if not isinstance(decoded, list):
        return None
    return [str(segment_id) for segment_id in decoded]


def upsert_queue_row(job_id: str, project_id: str = None, chapter_id: str = None,
                     split_part: int = 0, status: str = 'queued', custom_title: str = None,
                     engine: str = None, segment_ids: Optional[List[str]] = None,
                     force_rerender: Optional[bool] = None, kind: Optional[str] = None):
    """
    Insert or update a processing_queue row for any job type.
    Called by enqueue() so EVERY job appears in the global queue.
    Uses an upsert so rows created earlier by add_to_queue() still receive
    their final display metadata once the live job object is created.
    ``force_rerender`` left as None keeps what the row already records
    (not forced for a new row). ``kind`` left as None keeps the kind
    the row records, or derives one from ``engine`` when it records none.
    """
    explicit_kind = kind if kind in JOB_KINDS else None
    stored_kind = resolve_job_kind(kind=kind, engine=engine) if (kind or engine) else None
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            now = time.time()
            encoded_segment_ids = _encode_segment_ids(segment_ids)
            cursor.execute("""
                INSERT INTO processing_queue (id, project_id, chapter_id, segment_ids, split_part, status, created_at, custom_title, engine, force_rerender, kind)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    project_id = COALESCE(excluded.project_id, processing_queue.project_id),
                    chapter_id = COALESCE(excluded.chapter_id, processing_queue.chapter_id),
                    segment_ids = COALESCE(excluded.segment_ids, processing_queue.segment_ids),
                    split_part = COALESCE(excluded.split_part, processing_queue.split_part),
                    custom_title = COALESCE(excluded.custom_title, processing_queue.custom_title),
                    engine = COALESCE(excluded.engine, processing_queue.engine),
                    kind = COALESCE(?, processing_queue.kind, excluded.kind),
                    force_rerender = CASE WHEN ? IS NULL THEN processing_queue.force_rerender ELSE excluded.force_rerender END
            """, (job_id, project_id, chapter_id, encoded_segment_ids, split_part, status, now, custom_title, engine,
                  int(bool(force_rerender)), stored_kind, explicit_kind, force_rerender))
            conn.commit()
            trace(
                "queue.upsert",
                job_id=job_id,
                project_id=project_id,
                chapter_id=chapter_id,
                status=status,
                custom_title=custom_title,
                engine=engine,
                segment_ids=segment_ids,
            )

def add_to_queue(project_id: str, chapter_id: str, split_part: int = 0, queue_id: Optional[str] = None,
                 force_rerender: bool = False):
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()

            # Check if already in queue
            cursor.execute("SELECT id FROM processing_queue WHERE chapter_id = ? AND status NOT IN ('done', 'failed', 'cancelled')", (chapter_id,))
            if cursor.fetchone():
                return None

            # Keep completed segment history and the finished chapter audio when
            # queueing again. The old chapter outputs are removed only after the
            # new render succeeds (chapters_cleanup.remove_superseded_chapter_audio).
            from .chapters import cleanup_chapter_audio_files

            cursor.execute(
                "SELECT id FROM chapter_segments WHERE chapter_id = ? AND audio_status = 'processing'",
                (chapter_id,)
            )
            stale_processing_ids = [row["id"] for row in cursor.fetchall()]
            if stale_processing_ids:
                placeholders = ",".join(["?"] * len(stale_processing_ids))
                cursor.execute(
                    f"""
                    UPDATE chapter_segments
                    SET audio_status = 'unprocessed',
                        audio_file_path = NULL,
                        audio_generated_at = NULL
                    WHERE id IN ({placeholders})
                    """,
                    stale_processing_ids
                )
                cleanup_chapter_audio_files(
                    project_id, chapter_id, stale_processing_ids, delete_chapter_outputs=False
                )

            # The caller may pass the id it already wrote a job under, so the
            # row never exists without its job (#524).
            queue_id = queue_id or f"job-{uuid.uuid4()}"
            now = time.time()
            cursor.execute("""
                INSERT INTO processing_queue (id, project_id, chapter_id, split_part, status, created_at, force_rerender)
                VALUES (?, ?, ?, ?, 'queued', ?, ?)
            """, (queue_id, project_id, chapter_id, split_part, now, int(bool(force_rerender))))

            # Mark the chapter as actively queued without touching segment-level progress.
            # audio_generated_at stays: it is the render time of the chapter audio
            # still on disk. Clearing it hid that audio's staleness, so a render
            # that then failed or was cancelled let the old file come back as
            # current (#528).
            cursor.execute("""
                UPDATE chapters
                SET audio_status = 'processing',
                    audio_file_path = NULL,
                    audio_length_seconds = NULL
                WHERE id = ?
            """, (chapter_id,))

            conn.commit()
            trace(
                "queue.add_to_queue",
                job_id=queue_id,
                project_id=project_id,
                chapter_id=chapter_id,
                split_part=split_part,
                reset_processing_segment_ids=stale_processing_ids,
            )
            return queue_id

def get_queue() -> List[Dict[str, Any]]:
    from .core import get_studio_db_path
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            studio_db = get_studio_db_path()
            cursor.execute("ATTACH DATABASE ? AS studio_db", (str(studio_db),))
            # Return active jobs sorted by created_at, then history items
            cursor.execute("""
                SELECT q.*, p.name as project_name, c.title as chapter_title, 
                       c.predicted_audio_length, c.char_count,
                       c.audio_status as chapter_audio_status,
                       c.audio_file_path as chapter_audio_file_path,
                       c.audio_length_seconds,
                       s.audio_duration_seconds as produced_audio_length,
                       s.chars as produced_chars,
                       s.word_count as produced_word_count,
                       s.segment_count as produced_segment_count
                FROM processing_queue q
                LEFT JOIN projects p ON q.project_id = p.id
                LEFT JOIN chapters c ON q.chapter_id = c.id
                LEFT JOIN studio_db.render_performance_samples s ON s.id = (
                    SELECT latest.id
                    FROM studio_db.render_performance_samples latest
                    WHERE latest.job_id = q.id
                    ORDER BY latest.completed_at DESC, latest.id DESC
                    LIMIT 1
                )
                ORDER BY 
                   CASE WHEN q.status IN ('queued', 'waiting_for_resources', 'running', 'preparing', 'finalizing') THEN 0 ELSE 1 END,
                   CASE WHEN q.status IN ('queued', 'waiting_for_resources', 'running', 'preparing', 'finalizing') THEN q.created_at END ASC,
                   CASE WHEN q.status IN ('queued', 'waiting_for_resources', 'running', 'preparing', 'finalizing') THEN q.rowid END ASC,
                   q.completed_at DESC,
                   q.created_at DESC,
                   q.rowid DESC
            """)
            rows = cursor.fetchall()
            cursor.execute("DETACH DATABASE studio_db")
            queue_rows = []
            for row in rows:
                item = dict(row)
                decoded_segment_ids = _decode_segment_ids(item.get("segment_ids"))
                if decoded_segment_ids is None:
                    item.pop("segment_ids", None)
                else:
                    item["segment_ids"] = decoded_segment_ids
                # A row whose job object is not written yet has no kind stored.
                item["kind"] = resolve_job_kind(kind=item.get("kind"), engine=item.get("engine"))
                item["force_rerender"] = bool(item.get("force_rerender"))
                queue_rows.append(item)
            _attach_cancel_stop_points(cursor, queue_rows)
            return queue_rows


def _attach_cancel_stop_points(cursor, queue_rows: List[Dict[str, Any]]) -> None:
    """Say where a cancelled render stopped: how many of its segments are rendered.

    Counts come from the segment rows' ``audio_status`` (set only by the guarded
    render write-back), never from files on disk. A job scoped to some segments
    counts only those. Only the newest job of a chapter gets the fields: once a
    later job has run, the segment rows describe that job, not the cancelled one.
    """
    newest_by_chapter: Dict[str, Dict[str, Any]] = {}
    for item in queue_rows:
        chapter_id = item.get("chapter_id")
        if not chapter_id:
            continue
        best = newest_by_chapter.get(chapter_id)
        if best is None or (item.get("created_at") or 0) > (best.get("created_at") or 0):
            newest_by_chapter[chapter_id] = item

    stopped = [
        item for item in queue_rows
        if item.get("status") == "cancelled" and item.get("chapter_id")
        and newest_by_chapter.get(item["chapter_id"]) is item
    ]
    # One query for every stopped chapter, not one per chapter (#530).
    segments_by_chapter = _segment_rows_by_chapter(cursor, [item["chapter_id"] for item in stopped])

    for item in stopped:
        rows = segments_by_chapter.get(item["chapter_id"], {})
        scope = item.get("segment_ids")
        if scope:
            rows = {sid: rows[sid] for sid in scope if sid in rows}
        total = len(rows)
        if total == 0:
            continue
        if item.get("force_rerender"):
            # A forced re-render renders every line again, so a line still done
            # from before it started was not rendered by this job. Counting it
            # showed "Stopped at 40 of 40" for a render cancelled early (#515).
            # The row records the flag (migration 4), so this holds for rows
            # whose job the job state has already pruned.
            since = item.get("started_at")
            done = sum(
                1 for row in rows.values()
                if row["audio_status"] == "done" and since is not None
                and (row["audio_generated_at"] or 0) >= since
            )
        else:
            done = sum(1 for row in rows.values() if row["audio_status"] == "done")
        item["cancelled_segments_done"] = done
        item["cancelled_segments_total"] = total


# Bound on the ids in one IN (...) list, under SQLite's oldest variable limit.
_IN_LIST_CHUNK = 500


def _segment_rows_by_chapter(cursor, chapter_ids: List[str]) -> Dict[str, Dict[str, Any]]:
    """``{chapter_id: {segment_id: row}}`` for the given chapters, in few queries."""
    by_chapter: Dict[str, Dict[str, Any]] = {}
    unique_ids = list(dict.fromkeys(chapter_ids))
    for start in range(0, len(unique_ids), _IN_LIST_CHUNK):
        chunk = unique_ids[start:start + _IN_LIST_CHUNK]
        placeholders = ",".join("?" * len(chunk))
        cursor.execute(
            f"SELECT chapter_id, id, audio_status, audio_generated_at FROM chapter_segments WHERE chapter_id IN ({placeholders})",
            chunk,
        )
        for row in cursor.fetchall():
            by_chapter.setdefault(row["chapter_id"], {})[row["id"]] = row
    return by_chapter


def clear_queue() -> bool:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            # 1. Reset chapter status for all pending/preparing jobs (NOT running or failed)
            cursor.execute("""
                UPDATE chapters 
                SET audio_status = 'unprocessed' 
                WHERE id IN (
                    SELECT chapter_id FROM processing_queue 
                    WHERE status IN ('queued', 'waiting_for_resources', 'preparing')
                )
            """)
            # 2. Delete all non-running queue items (including done, failed and cancelled)
            cursor.execute("DELETE FROM processing_queue WHERE status IN ('queued', 'waiting_for_resources', 'preparing', 'done', 'failed', 'cancelled')")
            conn.commit()
            return True

def update_queue_item(queue_id: str, status: str, audio_length_seconds: float = 0.0, force_chapter_id: str = None, output_file: str = None, error: str = None, chapter_scoped: bool = True):
    import logging

    logger = logging.getLogger(__name__)
    should_update_chapter = chapter_scoped
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            now = time.time()

            updates = ["status = ?"]
            params = [status]

            if status == 'running':
                updates.append("started_at = COALESCE(started_at, ?)")
                params.append(now)
                updates.append("completed_at = NULL")
                updates.append("error = NULL")
            elif status == 'preparing':
                # Preparing is not processing time. Treat it as a reset-friendly active state.
                updates.append("started_at = NULL")
                updates.append("completed_at = NULL")
                updates.append("error = NULL")
            elif status in ('queued', 'waiting_for_resources'):
                updates.append("started_at = NULL")
                updates.append("completed_at = NULL")
                updates.append("error = NULL")
            elif status in ('done', 'failed', 'cancelled'):
                updates.append("completed_at = ?")
                params.append(now)
            if status in ('done', 'failed', 'cancelled') or error is not None:
                updates.append("error = ?")
                params.append(error if status in ('failed', 'cancelled') else None)

            params.append(queue_id)
            cursor.execute(f"UPDATE processing_queue SET {', '.join(updates)} WHERE id = ?", params)

            # If it's a chapter job, sync the chapters table
            cursor.execute("SELECT chapter_id, project_id, engine FROM processing_queue WHERE id = ?", (queue_id,))
            row = cursor.fetchone()

            cid = row['chapter_id'] if row else None
            if row is None and force_chapter_id and status in ('failed', 'cancelled'):
                # The row was cleared while the job ran (cancel all, clear
                # queue). The chapter must still leave 'processing' (#509).
                cid = force_chapter_id
            if cid:
                engine = row["engine"] if row else None
                if should_update_chapter:
                    if status == 'done':
                        cursor.execute("""
                            UPDATE chapters 
                            SET audio_status = 'done', 
                                audio_file_path = ?, 
                                audio_generated_at = ?, 
                                audio_length_seconds = ? 
                            WHERE id = ?
                        """, (output_file, now, audio_length_seconds, cid))
                        from ..engines.voice_engines import is_tts_engine
                        if is_tts_engine(engine) or engine == "mixed":
                            logger.info(
                                "[%s-debug %s] queue-sync id=%s engine=%s status=%s chapter=%s output_file=%s audio_length=%s",
                                engine,
                                time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()),
                                queue_id,
                                engine,
                                status,
                                cid,
                                output_file,
                                audio_length_seconds,
                            )
                    elif status == 'failed' and row is not None:
                        cursor.execute("UPDATE chapters SET audio_status = 'unprocessed' WHERE id = ?", (cid,))
                    elif status in ('failed', 'cancelled'):
                        # A cancelled render (or one whose row is gone) leaves
                        # the chapter as it was: never 'processing'. The kept
                        # chapter audio, if any, is found again by the chapter
                        # list's reconcile (#509).
                        cursor.execute(
                            "UPDATE chapters SET audio_status = 'unprocessed' WHERE id = ? AND audio_status = 'processing'",
                            (cid,),
                        )
                    elif status == 'running':
                        cursor.execute("UPDATE chapters SET audio_status = 'processing' WHERE id = ?", (cid,))
                elif status == 'done':
                    # A line retry can fix the last failed line. It only lifts
                    # the error: it never marks the chapter rendered.
                    cursor.execute("""
                        UPDATE chapters SET audio_status = 'unprocessed'
                        WHERE id = ? AND audio_status IN ('error', 'failed')
                          AND NOT EXISTS (
                            SELECT 1 FROM chapter_segments s
                            WHERE s.chapter_id = chapters.id AND s.audio_status IN ('error', 'failed')
                          )
                    """, (cid,))
            conn.commit()
            trace(
                "queue.update_item",
                job_id=queue_id,
                status=status,
                chapter_scoped=chapter_scoped,
                should_update_chapter=should_update_chapter,
                project_id=row["project_id"] if row else None,
                chapter_id=row["chapter_id"] if row else None,
                engine=row["engine"] if row else None,
                output_file=output_file,
                audio_length_seconds=audio_length_seconds,
            )

def reconcile_queue_status(active_ids: List[str], known_job_statuses: Optional[Dict[str, str]] = None):
    """
    Reconcile active queue rows against the in-memory job map.

    - rows still active in SQLite but terminal in memory are updated to that
      terminal status
    - rows active in SQLite and absent from active memory are cancelled
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            now = time.time()
            placeholders = ','.join(['?'] * len(active_ids)) if active_ids else "''"

            terminal_ids = []
            terminal_pairs: list[tuple[str, str]] = []
            if known_job_statuses:
                terminal_pairs = [
                    (job_id, status)
                    for job_id, status in known_job_statuses.items()
                    if status in TERMINAL_QUEUE_STATUSES
                ]
                terminal_ids = [job_id for job_id, _status in terminal_pairs]

            for job_id, status in terminal_pairs:
                cursor.execute(
                    """
                    UPDATE processing_queue
                    SET status = ?,
                        completed_at = COALESCE(completed_at, ?)
                    WHERE id = ?
                      AND status IN ('queued', 'waiting_for_resources', 'preparing', 'running', 'finalizing')
                    """,
                    (status, now, job_id),
                )

            # Find jobs that are in processing state but not active in state.json
            cursor.execute(f"""
                UPDATE processing_queue 
                SET status = 'cancelled', completed_at = ? 
                WHERE status IN ('running', 'queued', 'waiting_for_resources', 'preparing', 'finalizing')
                  AND id NOT IN ({placeholders})
                  AND id NOT IN ({','.join(['?'] * len(terminal_ids)) if terminal_ids else "''"})
            """, (now, *active_ids, *terminal_ids))

            # Also sync chapter status, but only when the chapter has no 'done' row
            cursor.execute(f"""
                UPDATE chapters
                SET audio_status = 'unprocessed'
                WHERE id IN (
                    SELECT chapter_id FROM processing_queue
                    WHERE status = 'cancelled'
                      AND id NOT IN ({placeholders})
                      AND id NOT IN ({','.join(['?'] * len(terminal_ids)) if terminal_ids else "''"})
                )
                  AND NOT EXISTS (
                    SELECT 1 FROM processing_queue pq_done
                    WHERE pq_done.chapter_id = chapters.id
                      AND pq_done.status = 'done'
                  )
            """, (*active_ids, *terminal_ids))

            conn.commit()
            trace(
                "queue.reconcile_status",
                active_ids=active_ids,
                known_job_statuses=known_job_statuses,
                terminal_ids=terminal_ids,
            )

def reorder_queue(queue_ids: List[str]) -> bool:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            # SQLite driver implicit transactions conflict with BEGIN
            now = time.time()
            for idx, qid in enumerate(queue_ids):
                cursor.execute("UPDATE processing_queue SET created_at = ? WHERE id = ?", (now + idx, qid))
            conn.commit()
            return True

def list_jobs_by_status(status: str) -> list[dict]:
    """Return all processing_queue rows with the given status as dicts.

    Keys returned match the processing_queue schema: ``id``, ``project_id``,
    ``chapter_id``, ``segment_ids``, ``split_part``, ``status``,
    ``created_at``, ``started_at``, ``completed_at``, ``custom_title``,
    ``engine``, ``error``, ``force_rerender``, ``kind``.

    Used by the scheduler recovery module to load interrupted tasks after
    a restart.  An empty list is returned when no rows match.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT * FROM processing_queue WHERE status = ?", (status,)
            )
            rows = cursor.fetchall()
            result = []
            for row in rows:
                item = dict(row)
                item["segment_ids"] = _decode_segment_ids(item.get("segment_ids"))
                result.append(item)
            return result


def clear_completed_queue() -> int:
    """Deletes all 'done', 'failed', and 'cancelled' items from the processing queue."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM processing_queue WHERE status IN ('done', 'failed', 'cancelled')")
            conn.commit()
            return cursor.rowcount

def remove_from_queue(queue_id: str) -> bool:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()

            # 1. Reset chapter status before deletion IF it's not already 'done'
            cursor.execute("""
                UPDATE chapters 
                SET audio_status = 'unprocessed'
                WHERE id IN (
                    SELECT chapter_id FROM processing_queue 
                    WHERE id = ? AND status != 'done'
                )
            """, (queue_id,))

            # 2. Delete the queue item
            cursor.execute("DELETE FROM processing_queue WHERE id = ?", (queue_id,))
            conn.commit()
            return cursor.rowcount > 0


def list_waiting_job_order() -> list[str]:
    """Ids of queued and waiting jobs in stored queue order, in one query (#530).

    Same order the admission pass built from two ``list_jobs_by_status`` calls:
    oldest ``created_at`` first, queued before waiting on a tie, then row order.
    """
    with _db_lock:
        with get_connection() as conn:
            rows = conn.execute(
                """
                SELECT id FROM processing_queue
                 WHERE status IN ('queued', 'waiting_for_resources')
                 ORDER BY COALESCE(created_at, 0.0),
                          CASE status WHEN 'queued' THEN 0 ELSE 1 END,
                          rowid
                """
            ).fetchall()
            return [str(row["id"]) for row in rows]
