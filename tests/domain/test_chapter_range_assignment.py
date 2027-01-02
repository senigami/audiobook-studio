"""Backend word-boundary snapping for sub-sentence span assignment.

Covers ``_apply_range_assignment`` / ``_snap_offset_to_word_boundary`` in
``app/domain/chapters/operations.py``: a drag-selected range whose raw offsets
land mid-word must split at the nearest enclosing WHOLE-word boundary, never
inside a word. This is the authoritative enforcement point (INV-SNAP-1): the
backend snaps independently of the frontend.

TWIN: the identical algorithm lives in the frontend at
``frontend/src/pages/ChapterEditor/components/ScriptView.tsx``
(``snapOffsetToWordBoundary``, task 001). If either side's snapping behavior
changes, the other must be updated in lockstep.
"""
from __future__ import annotations

import threading
import uuid

import pytest

from app.db.core import _db_lock, get_connection
from app.db.projects import create_project
from app.db.chapters import create_chapter
from app.db.characters import create_character
from app.db.segments import get_chapter_segments, sync_chapter_segments
from app.domain.chunk_groups import rows_as_groups
from app.domain.chapters.operations import (
    _snap_offset_to_word_boundary,
    get_script_view_payload,
    save_script_assignments,
)


def _make_chapter_with_segments(texts: list[str]) -> tuple[str, str, list[str]]:
    """Create a project + chapter, then replace its segments with controlled
    rows whose text_content is exactly ``texts`` (deterministic offsets)."""
    pid = create_project("Range Assign Test")
    cid = create_chapter(pid, "Chapter 1", text_content=" ".join(texts))
    seg_ids: list[str] = []
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        run = uuid.uuid4().hex[:8]
        for order, text in enumerate(texts):
            sid = f"seg_{run}_{order}"
            seg_ids.append(sid)
            conn.execute(
                """
                INSERT INTO chapter_segments
                    (id, chapter_id, segment_order, text_content, audio_status)
                VALUES (?, ?, ?, ?, 'unprocessed')
                """,
                (sid, cid, order, text),
            )
        conn.commit()
    return pid, cid, seg_ids


def _ordered_texts(chapter_id: str) -> list[str]:
    return [s["text_content"] for s in get_chapter_segments(chapter_id)]


def _text_to_character(chapter_id: str) -> dict[str, str | None]:
    """Map each segment's text_content -> its character_id, so a test can assert
    the assignment landed on exactly the snapped span and not its neighbours."""
    return {s["text_content"]: s["character_id"] for s in get_chapter_segments(chapter_id)}


# --------------------------------------------------------------------------- #
# Unit-level: the snapping helper itself (boundary cases)
# --------------------------------------------------------------------------- #

def test_snap_offset_zero_unchanged():
    assert _snap_offset_to_word_boundary("hello world", 0, "start") == 0


def test_snap_offset_at_len_unchanged():
    t = "hello world"
    assert _snap_offset_to_word_boundary(t, len(t), "end") == len(t)


def test_snap_offset_on_whitespace_boundary_unchanged():
    # "hello world" -> offset 5 sits before the space, offset 6 after it.
    assert _snap_offset_to_word_boundary("hello world", 5, "end") == 5
    assert _snap_offset_to_word_boundary("hello world", 6, "start") == 6


def test_snap_start_inside_word_moves_backward():
    # "hello world", offset 8 is inside "world" (w=6,o=7,r=8) -> start snaps to 6.
    assert _snap_offset_to_word_boundary("hello world", 8, "start") == 6


def test_snap_end_inside_word_moves_forward():
    # "hello world", offset 2 is inside "hello" -> end snaps to 5.
    assert _snap_offset_to_word_boundary("hello world", 2, "end") == 5


def test_snap_end_inside_trailing_punctuation_keeps_comma_with_word():
    # "said Marcus, quietly" -> word "Marcus," is chars 5..11 (comma at 11).
    t = "said Marcus, quietly"
    # offset 8 is inside "Marcus," -> end snaps forward past the comma to 12.
    assert _snap_offset_to_word_boundary(t, 8, "end") == 12
    assert t[5:12] == "Marcus,"


def test_snap_selection_wholly_inside_one_word_expands_to_whole_word():
    # A start+end pair that both land strictly inside the same word "brave"
    # (chars 6..11 of "hello brave world") expand outward to the whole word:
    # start snaps back to 6, end snaps forward to 11.
    t = "hello brave world"
    assert _snap_offset_to_word_boundary(t, 8, "start") == 6
    assert _snap_offset_to_word_boundary(t, 9, "end") == 11
    assert t[6:11] == "brave"


def test_snap_out_of_range_offsets_pass_through_unchanged():
    # INV-SNAP-2 precise contract: the algorithm does NOT clamp. An out-of-range
    # offset (negative, or > len) is returned verbatim -- safety comes from
    # _split_segment_at_offset's own guard treating it as a no-op split.
    t = "hello world"
    assert _snap_offset_to_word_boundary(t, -3, "start") == -3
    assert _snap_offset_to_word_boundary(t, len(t) + 5, "end") == len(t) + 5


# --------------------------------------------------------------------------- #
# Behavior-level: observable final text after save_script_assignments (R1 bar)
# --------------------------------------------------------------------------- #

def test_mid_word_start_offset_snaps_split_to_word_start():
    # Single segment "hello brave world". Raw start_offset 8 lands inside
    # "brave" (offset 6..11). It must snap back to 6 so the assigned span
    # begins at "brave", not "ave".
    _, cid, [sid] = _make_chapter_with_segments(["hello brave world"])
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": sid, "start_offset": 8,
            "end_span_id": sid, "end_offset": 17,  # end == len -> untouched
            "character_id": "char-1",
        }],
    )
    texts = _ordered_texts(cid)
    # Left remnant is the whole word prefix "hello "; assigned span is "brave world".
    assert "brave world" in texts
    assert not any(t.startswith("ave") for t in texts)
    # The assignment must land on the snapped span itself, not the "hello " remnant.
    by_char = _text_to_character(cid)
    assert by_char["brave world"] == "char-1"
    assert by_char["hello "] is None


def test_mid_word_end_offset_snaps_split_to_word_end():
    # Raw end_offset 8 lands inside "brave" -> must snap forward to 11 so the
    # assigned span ends at the whole word "hello brave".
    _, cid, [sid] = _make_chapter_with_segments(["hello brave world"])
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": sid, "start_offset": 0,
            "end_span_id": sid, "end_offset": 8,
            "character_id": "char-1",
        }],
    )
    texts = _ordered_texts(cid)
    assert "hello brave" in texts
    # No fragment cut mid-word.
    assert not any(t == "hello bra" for t in texts)


def test_whitespace_boundary_offsets_unaffected():
    # R1 baseline: offsets already on whitespace boundaries produce the same
    # split as raw behavior. "hello brave world": start 6, end 11 -> "brave".
    _, cid, [sid] = _make_chapter_with_segments(["hello brave world"])
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": sid, "start_offset": 6,
            "end_span_id": sid, "end_offset": 11,
            "character_id": "char-1",
        }],
    )
    assert "brave" in _ordered_texts(cid)


def test_losslessness_preserved_after_snapped_split():
    original = "hello brave world"
    _, cid, [sid] = _make_chapter_with_segments([original])
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": sid, "start_offset": 8,
            "end_span_id": sid, "end_offset": 15,
            "character_id": "char-1",
        }],
    )
    assert "".join(_ordered_texts(cid)) == original


def test_cross_span_mid_word_both_ends_snap():
    # Two segments. start mid-word in seg 0, end mid-word in seg 1. Both must
    # snap to whole-word boundaries.
    #   seg0 = "the quick fox"  start_offset 5 -> inside "quick" (4..9) -> snap 4
    #   seg1 = "jumps over now"  end_offset 3 -> inside "jumps" (0..5) -> snap 5
    _, cid, seg_ids = _make_chapter_with_segments(["the quick fox", "jumps over now"])
    s0, s1 = seg_ids
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": s0, "start_offset": 5,
            "end_span_id": s1, "end_offset": 3,
            "character_id": "char-1",
        }],
    )
    texts = _ordered_texts(cid)
    # seg0 splits at 4: "the " + "quick fox"; seg1 splits at 5: "jumps" + " over now".
    assert "quick fox" in texts
    assert "jumps" in texts
    assert "".join(texts) == "the quick foxjumps over now"


def test_cross_span_trailing_punctuation_snaps_with_word():
    # end offset landing between "Marcus" and its comma snaps to include comma.
    #   seg0 = "then he spoke"
    #   seg1 = "said Marcus, quietly"  end_offset 11 (before comma) -> snap 12
    _, cid, seg_ids = _make_chapter_with_segments(["then he spoke", "said Marcus, quietly"])
    s0, s1 = seg_ids
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": s0, "start_offset": 0,
            "end_span_id": s1, "end_offset": 11,
            "character_id": "char-1",
        }],
    )
    texts = _ordered_texts(cid)
    # The assigned region's end word keeps its comma: "said Marcus," is intact.
    assert any("Marcus," in t for t in texts)
    assert "".join(texts) == "then he spokesaid Marcus, quietly"


def _paint(cid: str, sid: str, start: int, end: int) -> None:
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": sid, "start_offset": start,
            "end_span_id": sid, "end_offset": end,
            "character_id": "char-1",
        }],
    )


@pytest.mark.parametrize("order", [(0, 1, 2), (2, 1, 0), (0, 2, 1), (1, 0, 2)])
def test_words_painted_one_at_a_time_render_as_one_phrase(order):
    line = '"The character voice," said the narrator. '
    words = ['"The', "character", 'voice,"']
    _, cid, _ = _make_chapter_with_segments([line])
    for i in order:
        seg = next(s for s in get_chapter_segments(cid) if words[i] in s["text_content"])
        at = seg["text_content"].index(words[i])
        _paint(cid, seg["id"], at, at + len(words[i]))

    segs = get_chapter_segments(cid)
    assert "".join(s["text_content"] for s in segs) == line
    assert all(s["text_content"].strip() for s in segs)
    batches = get_script_view_payload(cid)["render_batches"]
    texts = {s["id"]: s["text_content"] for s in segs}
    assert ["".join(texts[i] for i in b["span_ids"]).strip() for b in batches] == [
        '"The character voice,"', "said the narrator.",
    ]
    # Audio is made one row at a time, so the phrase must be one row.
    assert ["".join(g["text_parts"]).strip() for g in rows_as_groups(segs, None)] == [
        '"The character voice,"', "said the narrator.",
    ]


def test_joining_words_keeps_the_offsets_of_a_synced_chapter_contiguous():
    text = '"The character voice," said the narrator. Nobody moved.'
    cid = create_chapter(create_project("Join Test"), "Chapter 1", text_content=text)
    sync_chapter_segments(cid, text)
    for word in ("character", '"The', 'voice,"'):
        seg = next(s for s in get_chapter_segments(cid) if word in s["text_content"])
        at = seg["text_content"].index(word)
        _paint(cid, seg["id"], at, at + len(word))
    with get_connection() as conn:
        rows = [dict(r) for r in conn.execute(
            "SELECT text_content, start_offset, end_offset, segment_order, character_id"
            " FROM chapter_segments WHERE chapter_id = ? ORDER BY segment_order", (cid,))]
    assert all(r["start_offset"] is not None for r in rows)
    assert [r["text_content"].strip() for r in rows if r["character_id"]] == ['"The character voice,"']
    assert [r["segment_order"] for r in rows] == list(range(len(rows)))
    assert [r["start_offset"] for r in rows[1:]] == [r["end_offset"] for r in rows[:-1]]
    assert "".join(r["text_content"] for r in rows).strip() == text


def test_painting_words_back_joins_the_sentence_again():
    line = "one two three. "
    _, cid, [sid] = _make_chapter_with_segments([line])
    _paint(cid, sid, 4, 7)
    assert _ordered_texts(cid) == ["one ", "two", " three. "]
    middle = get_chapter_segments(cid)[1]["id"]
    save_script_assignments(cid, assignments=[], range_assignments=[{
        "start_span_id": middle, "start_offset": 0,
        "end_span_id": middle, "end_offset": 3, "character_id": None,
    }])
    assert _ordered_texts(cid) == [line]


def test_painted_words_do_not_join_across_a_sentence_end():
    _, cid, [s0, s1] = _make_chapter_with_segments(['She ran. ', "He hid. "])
    save_script_assignments(cid, assignments=[], range_assignments=[{
        "start_span_id": s0, "start_offset": 0, "end_span_id": s1, "end_offset": 8,
        "character_id": "char-1",
    }])
    assert _ordered_texts(cid) == ["She ran. ", "He hid. "]


def test_painted_word_does_not_join_a_stage_direction():
    _, cid, [s0, s1] = _make_chapter_with_segments(["one two ", "three four. "])
    save_script_assignments(cid, assignments=[{
        "span_ids": [s0], "character_id": "char-1",
        "performance_data": {"kind": "stage_direction"},
    }])
    _paint(cid, s1, 0, 5)
    assert _ordered_texts(cid) == ["one two ", "three", " four. "]


def test_the_engine_limit_is_read_before_the_database_lock(monkeypatch):
    """Engine settings take the state lock, and other threads take the two locks
    in the order state then database. Reading them under _db_lock deadlocks."""
    held = []

    def limit(_engine):
        def probe():
            got = _db_lock.acquire(blocking=False)
            if got:
                _db_lock.release()
            held.append(not got)
        thread = threading.Thread(target=probe)
        thread.start()
        thread.join(5)
        return 500

    monkeypatch.setattr("app.domain.chapters.operations.get_text_chunk_limit", limit)
    _, cid, [sid] = _make_chapter_with_segments(["one two three. "])
    _paint(cid, sid, 4, 7)
    assert held == [False]


def test_painted_words_do_not_join_past_the_engine_limit(monkeypatch):
    monkeypatch.setattr("app.domain.chapters.operations.get_text_chunk_limit", lambda _engine: 8)
    _, cid, [sid] = _make_chapter_with_segments(["alpha bravo rest. "])
    _paint(cid, sid, 0, 5)
    right = get_chapter_segments(cid)[1]
    _paint(cid, right["id"], 1, 6)
    assert _ordered_texts(cid) == ["alpha", " bravo", " rest. "]


def test_cross_span_range_takes_blank_edges():
    _, cid, [s0, s1] = _make_chapter_with_segments([" one two", "three four "])
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": s0, "start_offset": 1,
            "end_span_id": s1, "end_offset": 10,
            "character_id": "char-1",
        }],
    )
    assert _ordered_texts(cid) == [" one two", "three four "]


def test_paragraph_break_after_the_painted_words_stays_its_own_piece():
    _, cid, [sid] = _make_chapter_with_segments(["hello brave\n\n"])
    _paint(cid, sid, 6, 11)
    assert _ordered_texts(cid) == ["hello ", "brave", "\n\n"]


def test_painted_words_join_across_a_title_like_mr():
    _, cid, [s0, s1] = _make_chapter_with_segments(["Mr. ", "Hale nodded. "])
    save_script_assignments(cid, assignments=[], range_assignments=[{
        "start_span_id": s0, "start_offset": 0, "end_span_id": s1, "end_offset": 12,
        "character_id": "char-1",
    }])
    assert _ordered_texts(cid) == ["Mr. Hale nodded. "]


def _voice_of(chapter_id: str) -> list[tuple[str, str | None]]:
    return [(s["text_content"], s["character_id"]) for s in get_chapter_segments(chapter_id)]


def test_painting_the_whole_sentence_back_makes_it_one_line_again():
    line = "one two three. "
    _, cid, [sid, next_id] = _make_chapter_with_segments([line, "Four. "])
    _paint(cid, sid, 4, 7)
    pieces = [s["id"] for s in get_chapter_segments(cid)][:3]

    save_script_assignments(cid, assignments=[{"span_ids": pieces, "character_id": None}])

    assert _voice_of(cid) == [(line, None), ("Four. ", None)]
    assert get_chapter_segments(cid)[1]["id"] == next_id


def test_painting_lines_with_the_voice_they_have_leaves_their_pieces_alone():
    _, cid, ids = _make_chapter_with_segments(["one ", "two ", "three. "])
    save_script_assignments(cid, assignments=[{"span_ids": ids, "character_id": None}])
    assert [s["id"] for s in get_chapter_segments(cid)] == ids


def test_painting_a_line_works_in_a_chapter_whose_rows_do_not_match_its_text():
    text = "One two three. Four."
    cid = create_chapter(create_project("Drift Test"), "Chapter 1", text_content=text)
    sync_chapter_segments(cid, text)
    first = get_chapter_segments(cid)[0]
    _paint(cid, first["id"], 4, 7)
    pieces = [s["id"] for s in get_chapter_segments(cid) if s["text_content"].strip() in ("One", "two", "three.")]
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", (text + " Added.", cid))
        conn.commit()

    save_script_assignments(cid, assignments=[{"span_ids": pieces, "character_id": None}])

    assert all(voice is None for _, voice in _voice_of(cid))
    assert "".join(_ordered_texts(cid)).strip() == text


def test_a_line_left_apart_by_a_blank_row_can_still_be_given_away_in_the_same_save():
    """Each pair of rows is judged once: "Wait" is not rejoined after the blank takes "there"."""
    pid, cid, (wait, blank, there) = _make_chapter_with_segments(["Wait", " ", "there"])
    first, second = (create_character(pid, name) for name in ("A", "B"))

    save_script_assignments(cid, assignments=[], range_assignments=[
        {"start_span_id": wait, "start_offset": 0, "end_span_id": there, "end_offset": 5, "character_id": first},
        # The blank row now holds " there".
        {"start_span_id": blank, "start_offset": 0, "end_span_id": blank, "end_offset": 6, "character_id": second},
    ])

    assert _ordered_texts(cid) == ["Wait", " there"]
    assert _text_to_character(cid) == {"Wait": first, " there": second}


def test_a_blank_row_painted_with_its_neighbours_joins_only_forwards():
    pid, cid, ids = _make_chapter_with_segments(["Wait", " ", "He ran. "])
    speaker = create_character(pid, "A")

    save_script_assignments(cid, assignments=[{"span_ids": ids, "character_id": speaker}])

    assert _ordered_texts(cid) == ["Wait", " He ran. "]
