"""Bring a chapter's segment rows back in step with its canonical text.

Every edit by position (a line edit or a split) assumes each row's text is
exactly the chapter text between its offsets. A save that stored Windows line
endings on the rows broke that, so such a chapter is repaired before the next
edit rather than cut in the wrong place.
"""
from __future__ import annotations

import sqlite3
from typing import Callable, Optional

from .chapter_locks import chapter_lock
from .chapters_helpers import normalize_line_endings
from .segment_contiguity import ContiguityViolation
from ..utils.text.textops import compute_chapter_metrics


def normalize_stored_line_endings(conn: sqlite3.Connection, chapter_id: str) -> None:
    """Rewrite rows that hold CR characters. Offsets are the caller's to redo."""
    from .segments import segment_text_hash

    hashed = "text_hash" in _columns(conn, "chapter_segments")
    rows = conn.execute(
        "SELECT id, text_content FROM chapter_segments WHERE chapter_id = ? AND instr(text_content, char(13)) > 0",
        (chapter_id,),
    ).fetchall()
    for row in rows:
        text = normalize_line_endings(row["text_content"])
        conn.execute("UPDATE chapter_segments SET text_content = ? WHERE id = ?", (text, row["id"]))
        if hashed:
            conn.execute(
                "UPDATE chapter_segments SET text_hash = ? WHERE id = ?", (segment_text_hash(text), row["id"])
            )


def rows_drifted(conn: sqlite3.Connection, chapter_id: str) -> bool:
    """Whether any row's text is not the chapter text at its offsets.

    False for rows that were never given offsets: there is nothing to compare.
    """
    if "text_hash" not in _columns(conn, "chapter_segments"):
        return False
    rows = conn.execute(
        "SELECT text_content, start_offset, end_offset FROM chapter_segments"
        " WHERE chapter_id = ? ORDER BY start_offset",
        (chapter_id,),
    ).fetchall()
    if not rows or any(r["start_offset"] is None or r["end_offset"] is None for r in rows):
        return False
    canon = _chapter_text(conn, chapter_id)
    position = 0
    for row in rows:
        start, end = row["start_offset"], row["end_offset"]
        if start != position or canon[start:end] != row["text_content"]:
            return True
        position = end
    return position != len(canon)


def realign_if_drifted(
    conn: sqlite3.Connection,
    chapter_id: str,
    segment_id: Optional[str] = None,
    check: Optional[Callable[[str], None]] = None,
) -> None:
    """Realign and commit, before an edit that splits rows by position.

    ``check`` is given the realigned text of ``segment_id`` and may raise to
    refuse the edit, which undoes the realignment too.
    """
    if not rows_drifted(conn, chapter_id):
        return
    with chapter_lock(conn, chapter_id, held_by="realign_rows"):
        cleanup = realign_rows(conn, chapter_id, segment_id)
        if check is not None:
            check(conn.execute("SELECT text_content FROM chapter_segments WHERE id = ?", (segment_id,)).fetchone()[0])
        conn.commit()
    if cleanup:
        from .segments import run_pending_segment_cleanup

        run_pending_segment_cleanup(cleanup)


def realign_rows(conn: sqlite3.Connection, chapter_id: str, segment_id: Optional[str] = None) -> Optional[dict]:
    """Make every row the exact slice of the chapter text at its offsets.

    Rows whose words are unchanged keep their id, voice, performance data and
    audio. The caller owns the transaction and must hold ``chapter_lock``.
    Raises ``ContiguityViolation`` when the chapter cannot be realigned, or
    when ``segment_id`` is not there with the same words afterwards. Returns
    the pending audio cleanup to run after the commit, if rows were removed.
    """
    words = _words(conn, segment_id)
    normalize_stored_line_endings(conn, chapter_id)
    stored = _chapter_text(conn, chapter_id)
    canon = normalize_line_endings(stored)
    if canon != stored:
        metrics = compute_chapter_metrics(canon)
        conn.execute(
            "UPDATE chapters SET text_content = ?, char_count = ?, word_count = ?, predicted_audio_length = ?"
            " WHERE id = ?",
            (canon, metrics["char_count"], metrics["word_count"], metrics["predicted_audio_length"], chapter_id),
        )

    cleanup = None
    if not _retile(conn, chapter_id, canon):
        # The words themselves differ somewhere: match what can be matched.
        from .segments import sync_chapter_segments

        cleanup = sync_chapter_segments(chapter_id, canon, conn=conn).get("pending_cleanup")
        if not _retile(conn, chapter_id, canon):
            raise ContiguityViolation(f"chapter {chapter_id}: lines could not be matched to the chapter text")

    if segment_id is not None and _words(conn, segment_id) != words:
        raise ContiguityViolation(f"chapter {chapter_id}: line {segment_id} no longer matches the chapter text")

    if "render_epoch" in _columns(conn, "chapters"):
        conn.execute("UPDATE chapters SET render_epoch = render_epoch + 1 WHERE id = ?", (chapter_id,))
    return cleanup


def _retile(conn: sqlite3.Connection, chapter_id: str, canon: str) -> bool:
    """Give every row its slice of ``canon``, if the rows' words spell it in order.

    Only whitespace may differ. Nothing is written unless every row fits.
    """
    from .segments import segment_text_hash

    rows = conn.execute(
        "SELECT id, text_content FROM chapter_segments WHERE chapter_id = ? ORDER BY segment_order",
        (chapter_id,),
    ).fetchall()
    spans = _spans(canon, [r["text_content"] or "" for r in rows])
    if spans is None:
        return False
    # ux_seg_start/ux_seg_end are checked row by row: park every row first.
    conn.executemany(
        "UPDATE chapter_segments SET start_offset = ?, end_offset = ? WHERE id = ?",
        [(-(i + 1), -(i + 1), r["id"]) for i, r in enumerate(rows)],
    )
    for row, (start, end) in zip(rows, spans):
        text = canon[start:end]
        conn.execute(
            "UPDATE chapter_segments SET start_offset = ?, end_offset = ? WHERE id = ?", (start, end, row["id"])
        )
        if text != row["text_content"]:
            conn.execute(
                "UPDATE chapter_segments SET text_content = ?, text_hash = ? WHERE id = ?",
                (text, segment_text_hash(text), row["id"]),
            )
    return True


def _spans(canon: str, texts: list[str]) -> Optional[list[tuple[int, int]]]:
    def skip_space(at: int, limit: int) -> int:
        while at < limit and canon[at].isspace():
            at += 1
        return at

    spans = []
    start = 0
    for index, text in enumerate(texts):
        position = start
        for number, word in enumerate(text.split()):
            after_space = skip_space(position, len(canon))
            if (number and after_space == position) or not canon.startswith(word, after_space):
                return None
            position = after_space + len(word)
        limit = len(canon)
        # A following blank line of its own keeps the rest of the whitespace.
        if text.strip() and index + 1 < len(texts) and not texts[index + 1].strip():
            limit = min(limit, position + len(text) - len(text.rstrip()))
        end = skip_space(position, limit)
        if end == start:
            return None
        spans.append((start, end))
        start = end
    return spans if start == len(canon) else None


def _words(conn: sqlite3.Connection, segment_id: Optional[str]) -> Optional[list[str]]:
    if segment_id is None:
        return None
    row = conn.execute("SELECT text_content FROM chapter_segments WHERE id = ?", (segment_id,)).fetchone()
    return (row[0] or "").split() if row else None


def _chapter_text(conn: sqlite3.Connection, chapter_id: str) -> str:
    row = conn.execute("SELECT text_content FROM chapters WHERE id = ?", (chapter_id,)).fetchone()
    return (row["text_content"] if row else None) or ""


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
