"""The line order of one chapter while a single save splits and joins its rows.

Splitting or joining a line moves the ``segment_order`` of every line after it.
Writing that each time made a large cast save quadratic, so the order is kept
here and written once, by ``finish``, before the save's one commit. Until then
the stored ``segment_order`` is out of date: read the order from ``ids``.
"""

from __future__ import annotations

import sqlite3
from typing import Any, Sequence

from app.db.segment_contiguity import assert_chapter_contiguity

from . import helpers


class RowBatch:
    def __init__(self, conn: sqlite3.Connection, chapter_id: str):
        self._conn = conn
        self._chapter_id = chapter_id
        self._stored: dict[str, int] = {}
        # Each line's distance from the one before it: a split or a join changes
        # only its neighbours', and any gap already in the chapter is kept.
        self._step: dict[str, int] = {}
        self.ids: list[str] = []
        previous = 0
        for row in conn.execute(
            "SELECT id, segment_order FROM chapter_segments WHERE chapter_id = ? ORDER BY segment_order",
            (chapter_id,),
        ):
            sid, order = str(row["id"]), row["segment_order"]
            self.ids.append(sid)
            self._stored[sid] = order
            self._step[sid] = order - previous
            previous = order
        self._all_have_offsets = False
        # Whether a line with offsets was split or joined.
        self.reshaped = False

    def __contains__(self, segment_id: str) -> bool:
        return segment_id in self._step

    def load(self, segment_ids: Sequence[str]) -> dict[str, dict[str, Any]]:
        return helpers._load_segment_rows_by_id(self._conn, segment_ids)

    def split(self, parent_id: str, new_id: str) -> None:
        """``new_id`` was inserted right after ``parent_id``."""
        self.ids.insert(self.ids.index(parent_id) + 1, new_id)
        self._step[new_id] = 1

    def join(self, left_id: str, right_id: str) -> None:
        """``right_id``, the line after ``left_id``, was joined into it."""
        position = self.ids.index(right_id)
        if position + 1 < len(self.ids):
            self._step[self.ids[position + 1]] += self._step[right_id] - 1
        del self.ids[position]
        del self._step[right_id]

    def all_have_offsets(self) -> bool:
        # Splits and joins never take offsets away, so a yes stays a yes.
        if not self._all_have_offsets:
            self._all_have_offsets = not any(
                self._conn.execute(
                    f"SELECT 1 FROM chapter_segments WHERE chapter_id = ? AND {column} IS NULL LIMIT 1",
                    (self._chapter_id,),
                ).fetchone()
                for column in ("start_offset", "end_offset")
            )
        return self._all_have_offsets

    def finish(self, *, has_epoch: bool) -> None:
        """Write the new order, then check the chapter once. The caller commits."""
        order = 0
        moved = []
        for sid in self.ids:
            order += self._step[sid]
            if self._stored.get(sid) != order:
                moved.append((order, sid))
        self._conn.executemany("UPDATE chapter_segments SET segment_order = ? WHERE id = ?", moved)
        if self.reshaped:
            assert_chapter_contiguity(self._conn, self._chapter_id)
            if has_epoch:
                self._conn.execute(
                    "UPDATE chapters SET render_epoch = render_epoch + 1 WHERE id = ?", (self._chapter_id,)
                )
