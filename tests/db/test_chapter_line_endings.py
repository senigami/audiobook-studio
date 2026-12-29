"""#730: stored lines and chapter text hold the same line endings, and a chapter
saved before that is repaired instead of cut in the wrong place."""
from __future__ import annotations

import pytest

from app.core import config
from app.db.chapters import create_chapter, get_chapter, update_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segment_contiguity import ContiguityViolation
from app.db.segments import segment_text_hash, sync_chapter_segments, update_segment
from app.domain.chapters.operations import (
    compact_script_view,
    get_resync_preview,
    save_script_assignments,
    split_segment,
)

TEXT = "First line.\n\nSecond line.\nThird line.\n\nFourth line."
KEPT = ("audio_status", "audio_file_path", "character_id", "speaker_profile_name", "performance_data")


def _rows(cid):
    with get_connection() as conn:
        return [dict(r) for r in conn.execute(
            "SELECT * FROM chapter_segments WHERE chapter_id = ? ORDER BY segment_order", (cid,))]


def _canon(cid):
    with get_connection() as conn:
        return conn.execute("SELECT text_content FROM chapters WHERE id = ?", (cid,)).fetchone()[0]


def _assert_in_step(cid, exact=True):
    """``exact=False`` for a plain save, which may leave an unchanged line
    without the space now after it."""
    canon, position = _canon(cid), 0
    for row in _rows(cid):
        assert "\r" not in row["text_content"]
        assert row["start_offset"] == position
        stored = canon[row["start_offset"]:row["end_offset"]]
        assert (stored if exact else stored.rstrip()) == (row["text_content"] if exact else row["text_content"].rstrip())
        assert row["text_hash"] == segment_text_hash(row["text_content"])
        position = row["end_offset"]
    assert position == len(canon)


def _chapter(text=TEXT):
    return create_chapter(create_project("Endings"), "C", text_content=text)


def _damage(cid):
    """The shape the old save left: LF chapter text, CRLF rows and offsets."""
    position = 0
    with get_connection() as conn:
        rows = _rows(cid)
        conn.execute("UPDATE chapter_segments SET start_offset = -rowid, end_offset = -rowid WHERE chapter_id = ?", (cid,))
        for n, row in enumerate(rows):
            text = row["text_content"].replace("\n", "\r\n")
            conn.execute(
                "UPDATE chapter_segments SET text_content = ?, text_hash = ?, start_offset = ?, end_offset = ?,"
                " audio_status = 'done', audio_file_path = ?, speaker_profile_name = 'Ada',"
                " character_id = ?, performance_data = NULL WHERE id = ?",
                (text, segment_text_hash(text), position, position + len(text), f"{n}.wav", f"c{n}", row["id"]),
            )
            position += len(text)
        conn.commit()
        project_id = conn.execute("SELECT project_id FROM chapters WHERE id = ?", (cid,)).fetchone()[0]
    # Real files, or reading the lines back would mark them unrendered.
    segment_dir = config.get_chapter_dir(project_id, cid) / "segments"
    segment_dir.mkdir(parents=True, exist_ok=True)
    for n in range(len(rows)):
        (segment_dir / f"{n}.wav").write_bytes(b"audio")
    return _rows(cid)


def _kept(row):
    return {k: row[k] for k in KEPT}


@pytest.mark.parametrize("ending", ["\r\n", "\r"])
def test_save_stores_lf_on_text_and_lines(ending):
    cid = _chapter()
    saved = update_chapter(cid, text_content=TEXT.replace("\n", ending) + " Fifth line.")

    assert _canon(cid) == TEXT + " Fifth line."
    _assert_in_step(cid, exact=False)
    # The returned revision is the stored text's, so the next save is accepted.
    assert saved["text_revision"] == get_chapter(cid)["text_revision"]
    assert update_chapter(cid, base_revision=saved["text_revision"], text_content=TEXT)["success"]


def test_new_chapter_and_resync_store_lf():
    cid = _chapter(TEXT.replace("\n", "\r\n"))
    _assert_in_step(cid)
    sync_chapter_segments(cid, TEXT.replace("\n", "\r\n"))
    _assert_in_step(cid)


def test_revise_after_a_windows_save_leaves_every_other_character():
    cid = _chapter()
    update_chapter(cid, text_content=(TEXT + " Fifth line.").replace("\n", "\r\n"))
    target = next(r for r in _rows(cid) if r["text_content"].startswith("Third"))

    assert update_segment(target["id"], text_content=target["text_content"].replace("Third", "3rd"), broadcast=False)

    assert _canon(cid) == (TEXT + " Fifth line.").replace("Third", "3rd")
    _assert_in_step(cid)


def test_revise_on_a_damaged_chapter_keeps_voices_and_other_audio():
    cid = _chapter()
    before = _damage(cid)
    target = before[2]

    assert update_segment(target["id"], text_content=target["text_content"].replace("Third", "3rd"), broadcast=False)

    assert _canon(cid) == TEXT.replace("Third", "3rd")
    _assert_in_step(cid)
    after = _rows(cid)
    assert [r["id"] for r in after] == [r["id"] for r in before]
    for old, new in zip(before, after):
        if old["id"] != target["id"]:
            assert _kept(new) == _kept(old)
    assert after[2]["audio_status"] == "unprocessed"
    assert after[2]["character_id"] == target["character_id"]


def test_resync_of_a_damaged_chapter_keeps_every_line():
    cid = _chapter()
    before = _damage(cid)
    assert get_resync_preview(cid, _canon(cid))["lost_assignments_count"] == 0

    sync_chapter_segments(cid, _canon(cid))

    _assert_in_step(cid)
    assert [(r["id"], _kept(r)) for r in _rows(cid)] == [(r["id"], _kept(r)) for r in before]


def test_split_on_a_damaged_chapter():
    cid = _chapter()
    before = _damage(cid)

    split_segment(before[1]["id"], 7)

    assert _canon(cid) == TEXT
    _assert_in_step(cid)
    assert _kept(_rows(cid)[0]) == _kept(before[0])


def test_refused_split_leaves_a_damaged_chapter_unchanged():
    cid = _chapter()
    before = _damage(cid)

    with pytest.raises(ValueError):
        split_segment(before[1]["id"], 500)

    assert _rows(cid) == before


def test_a_paragraph_break_the_row_had_lost_survives_the_edit():
    cid = _chapter("One line.\nTwo line. Three line.")
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", ("One line.\n\nTwo line. Three line.", cid))
        conn.commit()
    first = _rows(cid)[0]

    update_segment(first["id"], text_content=first["text_content"].replace("One", "1"), broadcast=False)

    assert _canon(cid) == "1 line.\n\nTwo line. Three line."
    _assert_in_step(cid)


def test_range_paint_on_a_damaged_chapter():
    cid = _chapter()
    before = _damage(cid)

    save_script_assignments(cid, assignments=[], range_assignments=[{
        "start_span_id": before[1]["id"], "start_offset": 0,
        "end_span_id": before[1]["id"], "end_offset": 6,
        "character_id": None, "speaker_profile_name": "Bee",
    }])

    assert _canon(cid) == TEXT
    _assert_in_step(cid)
    assert _kept(_rows(cid)[0]) == _kept(before[0])


def _break_words(cid):
    """A chapter text whose words are not the lines' words."""
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", (TEXT.replace("Third line.", "ThThird lin"), cid))
        conn.commit()
    return _canon(cid)


def _paint(cid, row_id, start, end, voice="Painted"):
    save_script_assignments(cid, assignments=[], range_assignments=[{
        "start_span_id": row_id, "start_offset": start, "end_span_id": row_id, "end_offset": end,
        "character_id": None, "speaker_profile_name": voice,
    }])


@pytest.mark.parametrize("act", [
    lambda cid, rows: update_segment(rows[0]["id"], text_content="1st line.\n\n", broadcast=False),
    lambda cid, rows: split_segment(rows[0]["id"], 6),
    lambda cid, rows: _paint(cid, rows[0]["id"], 0, 5),
], ids=["edit", "split", "paint"])
def test_a_garbled_chapter_text_is_refused_and_costs_no_line(act):
    cid = _chapter()
    before = _damage(cid)
    broken = _break_words(cid)

    with pytest.raises(ContiguityViolation):
        act(cid, before)

    assert _canon(cid) == broken
    assert _rows(cid) == before


def _grouped_crlf_row():
    """One row holding several lines, stored with Windows line endings."""
    text = "Red one\nBlue two\nGreen three words here\nTail end."
    cid = _chapter("Start.")
    update_chapter(cid, text_content="Start.\n" + text)
    with get_connection() as conn:
        first = _rows(cid)[0]
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ? AND id != ?", (cid, first["id"]))
        whole = ("Start.\n" + text).replace("\n", "\r\n")
        conn.execute(
            "UPDATE chapter_segments SET text_content = ?, start_offset = 0, end_offset = ?, segment_order = 0"
            " WHERE id = ?", (whole, len(whole), first["id"]))
        conn.commit()
    return cid, _rows(cid)[0]


def test_split_lands_where_it_was_chosen_in_the_old_text():
    cid, row = _grouped_crlf_row()

    split_segment(row["id"], row["text_content"].index("three"))

    assert [r["text_content"] for r in _rows(cid)] == [
        "Start.\nRed one\nBlue two\nGreen ", "three words here\nTail end."]


def test_painting_one_word_paints_only_that_word():
    cid, row = _grouped_crlf_row()
    text = row["text_content"]

    _paint(cid, row["id"], text.index("Green"), text.index(" three"))

    painted = [r["text_content"] for r in _rows(cid) if r["speaker_profile_name"] == "Painted"]
    assert [p.strip() for p in painted] == ["Green"]


def _moved_leading_space():
    """A row split before a space, then a Write save: the space belongs to the row before."""
    cid = _chapter("Hello there my friend and guest. Two.")
    split_segment(_rows(cid)[0]["id"], len("Hello there"))
    update_chapter(cid, text_content="Hello there my friend and guest.\n\nTwo.")
    row = next(r for r in _rows(cid) if "friend" in r["text_content"])
    assert row["text_content"].startswith(" my")
    return cid, row


def test_split_after_a_leading_space_moved_lands_before_the_word():
    cid, row = _moved_leading_space()

    split_segment(row["id"], row["text_content"].index("friend"))

    assert "friend" in [r["text_content"] for r in _rows(cid) if r["text_content"].startswith("friend")][0]


def test_edit_after_a_leading_space_moved_adds_no_space():
    cid, row = _moved_leading_space()

    update_segment(row["id"], text_content=row["text_content"].replace("friend", "pal"), broadcast=False)

    assert _canon(cid) == "Hello there my pal and guest.\n\nTwo."
    _assert_in_step(cid)


def _set_text(cid, text):
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", (text, cid))
        conn.commit()


def test_compact_realigns_drifted_whitespace_first():
    cid = _chapter("One. Two. Three.")
    _set_text(cid, "One.  Two. Three.")

    compact_script_view(cid)

    assert [r["text_content"] for r in _rows(cid)] == ["One.  Two. Three."]
    _assert_in_step(cid)


def test_compact_refuses_a_garbled_chapter_text():
    cid = _chapter("One. Two. Three.")
    before = _rows(cid)
    _set_text(cid, "One. Twwo. Three.")

    with pytest.raises(ContiguityViolation):
        compact_script_view(cid)

    assert _rows(cid) == before
