"""Pronunciation lexicon DB access.

Provides CRUD operations for the ``lexicon`` table. An entry belongs to one
book, to every book of a series, or to every book (``scope``).
All SQL is parameterized.  All writes use the shared ``_db_lock``.
"""

from __future__ import annotations

import time
import uuid
from typing import Any

from .core import _db_lock, get_connection


SCOPE_BOOK = "book"
SCOPE_SERIES = "series"
SCOPE_GLOBAL = "global"
# Most specific first: an entry earlier in this order wins over a later one.
LEXICON_SCOPES = (SCOPE_BOOK, SCOPE_SERIES, SCOPE_GLOBAL)


def _series_key(value: Any) -> str:
    return " ".join(str(value or "").split()).lower()


def _normalized(row: Any) -> dict[str, Any]:
    entry = dict(row)
    # Rows from before scopes existed have no scope: they are book entries.
    if entry.get("scope") not in LEXICON_SCOPES:
        entry["scope"] = SCOPE_BOOK
    return entry


def _project_series(cursor, project_id: str) -> str:
    cursor.execute("SELECT series FROM projects WHERE id = ?", (project_id,))
    row = cursor.fetchone()
    return " ".join(str((row["series"] if row else "") or "").split())


def resolve_lexicon(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep one entry per word: the most specific scope wins.

    A book entry beats a series entry, which beats an entry for every book.
    The input order is kept among the winners.
    """
    rank = {scope: index for index, scope in enumerate(LEXICON_SCOPES)}
    best: dict[str, dict[str, Any]] = {}
    for entry in entries:
        key = str(entry.get("word") or "").lower()
        if not key:
            continue
        held = best.get(key)
        if held is None or rank.get(entry.get("scope"), 0) < rank.get(held.get("scope"), 0):
            best[key] = entry
    winners = {id(entry) for entry in best.values()}
    return [entry for entry in entries if id(entry) in winners]


def get_lexicon(project_id: str) -> list[dict[str, Any]]:
    """Return the entries a render of *project_id* substitutes.

    Every render path reads this, so scope precedence is decided here once.
    """
    return resolve_lexicon(list_lexicon(project_id))


def list_lexicon(project_id: str) -> list[dict[str, Any]]:
    """Return every entry that reaches *project_id*, ordered by created_at.

    That is the book's own entries, the entries of its series and the entries
    for every book. Each carries ``scope`` and ``active``: false when a more
    specific entry for the same word wins.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            series = _series_key(_project_series(cursor, project_id))
            cursor.execute("SELECT * FROM lexicon ORDER BY created_at ASC")
            entries = []
            for row in cursor.fetchall():
                entry = _normalized(row)
                scope = entry["scope"]
                if scope == SCOPE_BOOK and entry["project_id"] != project_id:
                    continue
                if scope == SCOPE_SERIES and (not series or _series_key(entry.get("series")) != series):
                    continue
                entries.append(entry)
    winners = {entry["id"] for entry in resolve_lexicon(entries)}
    for entry in entries:
        entry["active"] = entry["id"] in winners
    return entries


def add_lexicon_entry(project_id: str, word: str, replacement: str, scope: str = SCOPE_BOOK) -> str:
    """Insert a new lexicon entry.  Returns the new entry's UUID.

    Raises:
        ValueError: if the scope is unknown, if a series entry is asked for a
            book with no series, or if the same scope already has an entry
            whose ``word`` case-insensitively matches *word*. ``apply_lexicon``
            applies entries as sequential substitutions over the same running
            string, so two entries for the same word would silently chain.
    """
    if scope not in LEXICON_SCOPES:
        raise ValueError("Unknown pronunciation scope.")
    entry_id = str(uuid.uuid4())
    created_at = time.time()
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            series = _project_series(cursor, project_id) if scope == SCOPE_SERIES else None
            if scope == SCOPE_SERIES and not series:
                raise ValueError("This book is not part of a series.")
            cursor.execute("SELECT * FROM lexicon WHERE LOWER(word) = LOWER(?)", (word,))
            for row in cursor.fetchall():
                other = _normalized(row)
                if other["scope"] != scope:
                    continue
                same_home = (
                    (scope == SCOPE_BOOK and other["project_id"] == project_id)
                    or (scope == SCOPE_SERIES and _series_key(other.get("series")) == _series_key(series))
                    or scope == SCOPE_GLOBAL
                )
                if same_home:
                    raise ValueError(f'A lexicon entry for "{word}" already exists.')
            cursor.execute(
                """
                INSERT INTO lexicon (id, project_id, word, replacement, created_at, scope, series)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (entry_id, project_id, word, replacement, created_at, scope, series),
            )
            conn.commit()
    return entry_id


def update_lexicon_entry(entry_id: str, *, word: str | None = None, replacement: str | None = None) -> bool:
    """Update word and/or replacement for *entry_id*.

    Returns True when a row was updated, False when the entry doesn't exist
    or no updatable fields were provided.
    """
    updates: dict[str, Any] = {}
    if word is not None:
        updates["word"] = word
    if replacement is not None:
        updates["replacement"] = replacement

    if not updates:
        return False

    fields = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [entry_id]

    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(f"UPDATE lexicon SET {fields} WHERE id = ?", values)
            conn.commit()
            return cursor.rowcount > 0


def delete_lexicon_entry(entry_id: str) -> bool:
    """Delete the lexicon entry with *entry_id*.

    Returns True when a row was deleted, False when not found.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM lexicon WHERE id = ?", (entry_id,))
            conn.commit()
            return cursor.rowcount > 0
