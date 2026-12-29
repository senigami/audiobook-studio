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
from app.domain.chapters.operations import get_resync_preview, save_script_assignments, split_segment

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


def test_edit_of_a_line_the_text_no_longer_holds_is_refused():
    cid = _chapter()
    before = _damage(cid)
    broken = TEXT.replace("Third line.", "ThThird lin")
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", (broken, cid))
        conn.commit()

    with pytest.raises(ContiguityViolation):
        update_segment(before[2]["id"], text_content="Anything.", broadcast=False)

    assert _canon(cid) == broken
    assert _rows(cid) == before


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
