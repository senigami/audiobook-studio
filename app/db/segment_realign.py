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
    conn: sqlite3.Connection, chapter_id: str, check: Optional[Callable[[], None]] = None
) -> None:
    """Realign and commit, before an edit that works by position.

    ``check`` runs after the realignment and may raise to refuse the edit,
    which undoes the realignment too.
    """
    if not rows_drifted(conn, chapter_id):
        return
    with chapter_lock(conn, chapter_id, held_by="realign_rows"):
        realign_rows(conn, chapter_id)
        if check is not None:
            check()
        conn.commit()


def realign_rows(conn: sqlite3.Connection, chapter_id: str) -> None:
    """Make every row the exact slice of the chapter text at its offsets.

    Only whitespace and line endings are repaired: every row keeps its id,
    words, voice, performance data and audio. When the words differ anywhere,
    neither side can be trusted, so ``ContiguityViolation`` is raised. The
    caller owns the transaction and must hold ``chapter_lock``.
    """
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
    if not _retile(conn, chapter_id, canon):
        raise ContiguityViolation(f"chapter {chapter_id}: the lines' words are not the chapter text's")
    if "render_epoch" in _columns(conn, "chapters"):
        conn.execute("UPDATE chapters SET render_epoch = render_epoch + 1 WHERE id = ?", (chapter_id,))


def same_place(old: str, new: str, position: int) -> int:
    """Where a position counted in ``old`` falls in ``new``, the same words respaced.

    The non-space characters before it are counted, and it stays on the same
    side of them: before the next word, or right after the last one.
    """
    if old == new or position <= 0:
        return position
    if position >= len(old):
        return len(new)
    solid = [index for index, char in enumerate(new) if not char.isspace()]
    before = sum(not char.isspace() for char in old[:position])
    if not old[position].isspace() and before < len(solid):
        return solid[before]
    return solid[before - 1] + 1 if before else 0


def keep_row_edges(old: str, new: str, edited: str) -> str:
    """Carry a realignment's whitespace change into text typed against ``old``.

    Where the edit left the row's leading or trailing space as it was, it takes
    the realigned row's instead: a space that moved to the previous line is not
    written twice, and a paragraph break the row had lost is not removed.
    """
    lead = old[: len(old) - len(old.lstrip())]
    if edited[: len(edited) - len(edited.lstrip())] == lead:
        edited = new[: len(new) - len(new.lstrip())] + edited.lstrip()
    tail = old[len(old.rstrip()):]
    if edited[len(edited.rstrip()):] == tail:
        edited = edited.rstrip() + new[len(new.rstrip()):]
    return edited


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


def _chapter_text(conn: sqlite3.Connection, chapter_id: str) -> str:
    row = conn.execute("SELECT text_content FROM chapters WHERE id = ?", (chapter_id,)).fetchone()
    return (row["text_content"] if row else None) or ""


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
