"""One cast save is one transaction (#804), and it writes what the per-step save wrote."""

from __future__ import annotations

import importlib
import os
import sqlite3

import pytest

TEXT = (
    "The door creaked. \u201cWho goes there?\u201d said Marcus. \u201cAnswer me,\u201d and then, \u201cright now.\u201d\n\n"
    "\u201cNobody,\u201d Jane replied. \u201cGo back to sleep.\u201d\n\n"
    "He waited a while. The night was long and very cold.\n\n"
    "\u201cI heard you,\u201d he said. Marcus said, \u201cStop,\u201d and then, \u201cright there.\u201d\n\n"
    "\u201cThis one stays,\u201d said Jane, \u201cas it is.\u201d\n\n"
    "one two three four five six seven\n\n"
    "\u201cLast words,\u201d he said."
)


@pytest.fixture
def clean_db(tmp_path):
    os.environ["DB_PATH"] = str(tmp_path / "test_script_save_atomic.db")
    import app.db.core
    importlib.reload(app.db.core)
    app.db.core.init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()
    yield


def _execute(sql, args=()):
    from app.db.core import get_connection

    with get_connection() as conn:
        rows = [dict(row) for row in conn.execute(sql, args)]
        conn.commit()
    return rows


def _line_rows(cid):
    return _execute("SELECT * FROM chapter_segments WHERE chapter_id = ? ORDER BY segment_order", (cid,))


def _find(cid, fragment):
    row = next(r for r in _line_rows(cid) if fragment in r["text_content"])
    return row["id"], row["text_content"]


def _span(cid, start_words, end_words=None, **speaker):
    start_id, start_text = _find(cid, start_words)
    end_id, end_text = _find(cid, end_words or start_words)
    words = end_words or start_words
    return {
        "start_span_id": start_id,
        "start_offset": start_text.index(start_words),
        "end_span_id": end_id,
        "end_offset": end_text.index(words) + len(words),
        **speaker,
    }


def _snapshot(pid, cid):
    """Everything the save can change, with no random ids in it."""
    from app.db.segments import segment_text_hash

    names = {r["id"]: r["name"] for r in _execute("SELECT id, name FROM characters")}
    rows = _line_rows(cid)
    for row in rows:
        assert row["text_hash"] == segment_text_hash(row["text_content"])
    position = {row["id"]: index for index, row in enumerate(rows)}
    chapter = _execute("SELECT audio_status FROM chapters WHERE id = ?", (cid,))[0]
    return {
        "rows": [
            (
                r["segment_order"], r["start_offset"], r["end_offset"], r["text_content"],
                names.get(r["character_id"]), r["speaker_profile_name"], r["performance_data"],
                r["audio_status"], r["audio_file_path"], r["speaker_basis"], r["needs_review"],
            )
            for r in rows
        ],
        "tombstones": sorted(r["filename"] for r in _execute("SELECT filename FROM segment_audio_tombstones")),
        "notes": sorted((position[r["segment_id"]], r["text"]) for r in _execute("SELECT * FROM chapter_notes")),
        "chapter_audio": chapter["audio_status"],
    }


def _mixed_chapter():
    from app.db.chapter_notes import add_chapter_note
    from app.db.chapters import create_chapter
    from app.db.characters import create_character
    from app.db.projects import create_project
    from app.db.segments import sync_chapter_segments
    from app.domain.chapters.operations import save_script_assignments

    pid = create_project("Book")
    cid = create_chapter(pid, "One", TEXT)
    sync_chapter_segments(cid, TEXT)
    cast = {name: create_character(pid, name) for name in ("Marcus", "Jane", "Hale")}
    # A line a person decided, then audio on some lines and a note.
    save_script_assignments(cid, assignments=[
        {"span_ids": [_find(cid, "This one stays")[0]], "character_id": cast["Hale"], "basis": "you"},
    ])
    rendered = ("The door", "Nobody", "He waited", "The night", "one two", "This one stays", "Last words")
    for number, fragment in enumerate(rendered):
        _execute(
            "UPDATE chapter_segments SET audio_status = 'done', audio_file_path = ? WHERE id = ?",
            (f"take{number}.wav", _find(cid, fragment)[0]),
        )
    _execute("UPDATE chapters SET audio_status = 'done' WHERE id = ?", (cid,))
    add_chapter_note(cid, _find(cid, "one two three")[0], "counting", None)
    add_chapter_note(cid, _find(cid, "said Marcus")[0], "follows its words", None)
    return pid, cid, cast


def _big_save(cid, cast):
    """Later quotations of a line first, as Casting Call sends them."""
    marcus = {"character_id": cast["Marcus"], "basis": "you", "needs_review": False}
    jane = {"character_id": cast["Jane"], "basis": "you", "needs_review": False}
    ranges = [
        _span(cid, "\u201cright now.\u201d", **marcus),
        _span(cid, "\u201cAnswer me,\u201d", **marcus),
        _span(cid, "\u201cWho goes there?\u201d", **marcus),
        _span(cid, "Go back to sleep.", **jane),
        # Across lines.
        _span(cid, "was long", "I heard", **marcus),
        _span(cid, "\u201cright there.\u201d", **jane),
        _span(cid, "\u201cStop,\u201d", **jane),
        # Automatic, on a line a person decided: left alone.
        _span(cid, "as it is", character_id=cast["Jane"], basis="ai"),
        # Word by word, so the pieces join again.
        _span(cid, "five", **jane),
        _span(cid, "four", **jane),
        _span(cid, "three", **jane),
        _span(cid, "two", **jane),
        # Records a decision only, on a line that has audio.
        _span(cid, "Last words", character_id=None, basis="ai", needs_review=True),
    ]
    whole = [
        {"span_ids": [_find(cid, "Nobody")[0]], **jane},
        {"span_ids": [_find(cid, "This one stays")[0]], "character_id": cast["Jane"], "basis": "ai"},
        # A line a range above also splits: its first piece joins what follows.
        {"span_ids": [_find(cid, "Marcus said")[0]], **jane},
    ]
    return whole, ranges


def test_a_mixed_save_writes_what_it_wrote_before(clean_db):
    from app.domain.chapters.operations import save_script_assignments

    pid, cid, cast = _mixed_chapter()
    whole, ranges = _big_save(cid, cast)

    save_script_assignments(cid, assignments=whole, range_assignments=ranges)
    first = _snapshot(pid, cid)
    # Then a paint that joins split rows back together.
    pieces = [r["id"] for r in _line_rows(cid) if r["start_offset"] < TEXT.index("\u201cNobody")]
    save_script_assignments(cid, assignments=[{"span_ids": pieces, "character_id": cast["Hale"]}])

    assert first == EXPECTED_FIRST
    assert _snapshot(pid, cid) == EXPECTED_SECOND


def test_an_error_on_a_late_range_leaves_the_chapter_and_the_cast_as_they_were(clean_db):
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import sync_chapter_segments
    from app.domain.chapters import casting_call

    text = "\n\n".join(f"\u201cLine {n},\u201d said Marcus." for n in range(5))
    pid = create_project("Book")
    cid = create_chapter(pid, "One", text)
    sync_chapter_segments(cid, text)
    ids = [line["id"] for line in casting_call.get_casting_suggestions(cid)["lines"]]
    before = _line_rows(cid)
    chapter_before = _execute("SELECT * FROM chapters WHERE id = ?", (cid,))
    # The database itself refuses the fourth line's split, after three have been made.
    _execute(
        "CREATE TRIGGER refuse_late BEFORE INSERT ON chapter_segments "
        "WHEN NEW.start_offset > (SELECT instr(text_content, 'Line 3') FROM chapters) "
        "AND NEW.start_offset < (SELECT instr(text_content, 'Line 4') FROM chapters) "
        "BEGIN SELECT RAISE(ABORT, 'disk full'); END"
    )

    with pytest.raises(sqlite3.IntegrityError, match="disk full"):
        casting_call.accept_casting_suggestions(cid, ids)

    assert _line_rows(cid) == before
    assert _execute("SELECT * FROM chapters WHERE id = ?", (cid,)) == chapter_before
    assert _execute("SELECT name FROM characters") == []
    assert _execute("SELECT * FROM chapter_locks") == []


EXPECTED_FIRST = {'chapter_audio': 'unprocessed',
 'notes': [(2, 'follows its words'), (20, 'counting')],
 'rows': [(0, 0, 18, 'The door creaked. ', None, None, None, 'done', 'take0.wav', None, 0),
          (1, 18, 36, '“Who goes there?” ', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (2, 36, 49, 'said Marcus. ', None, None, None, 'unprocessed', None, None, 0),
          (3, 49, 61, '“Answer me,”', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (4, 61, 72, ' and then, ', None, None, None, 'unprocessed', None, None, 0),
          (5, 72, 84, '“right now.”', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (6, 84, 86, '\n\n', None, None, None, 'unprocessed', None, None, 0),
          (7, 86, 110, '“Nobody,” Jane replied. ', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (8, 110, 129, '“Go back to sleep.”', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (9, 129, 131, '\n\n', None, None, None, 'unprocessed', None, None, 0),
          (10, 131, 150, 'He waited a while. ', None, None, None, 'done', 'take2.wav', None, 0),
          (11, 150, 160, 'The night ', None, None, None, 'unprocessed', None, None, 0),
          (12, 160, 185, 'was long and very cold.\n\n', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (13, 185, 193, '“I heard', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (14, 193, 209, ' you,” he said. ', None, None, None, 'unprocessed', None, None, 0),
          (15, 209, 229, 'Marcus said, “Stop,”', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (16, 229, 240, ' and then, ', None, None, None, 'unprocessed', None, None, 0),
          (17, 240, 254, '“right there.”', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (18, 254, 256, '\n\n', None, None, None, 'unprocessed', None, None, 0),
          (19,
           256,
           298,
           '“This one stays,” said Jane, “as it is.”\n\n',
           'Hale',
           None,
           None,
           'done',
           'take5.wav',
           'you',
           0),
          (20, 298, 302, 'one ', None, None, None, 'unprocessed', None, None, 0),
          (21, 302, 321, 'two three four five', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (22, 321, 333, ' six seven\n\n', None, None, None, 'unprocessed', None, None, 0),
          (23, 333, 355, '“Last words,” he said.', None, None, None, 'done', 'take6.wav', 'ai', 1)],
 'tombstones': ['take3.wav', 'take4.wav']}
EXPECTED_SECOND = {'chapter_audio': 'unprocessed',
 'notes': [(2, 'follows its words'), (18, 'counting')],
 'rows': [(0, 0, 18, 'The door creaked. ', 'Hale', None, None, 'unprocessed', None, 'you', 0),
          (1, 18, 36, '“Who goes there?” ', 'Hale', None, None, 'unprocessed', None, 'you', 0),
          (2, 36, 49, 'said Marcus. ', 'Hale', None, None, 'unprocessed', None, 'you', 0),
          (3, 49, 84, '“Answer me,” and then, “right now.”', 'Hale', None, None, 'unprocessed', None, 'you', 0),
          (4, 84, 86, '\n\n', 'Hale', None, None, 'unprocessed', None, 'you', 0),
          (5, 86, 110, '“Nobody,” Jane replied. ', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (6, 110, 129, '“Go back to sleep.”', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (7, 129, 131, '\n\n', None, None, None, 'unprocessed', None, None, 0),
          (8, 131, 150, 'He waited a while. ', None, None, None, 'done', 'take2.wav', None, 0),
          (9, 150, 160, 'The night ', None, None, None, 'unprocessed', None, None, 0),
          (10, 160, 185, 'was long and very cold.\n\n', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (11, 185, 193, '“I heard', 'Marcus', None, None, 'unprocessed', None, 'you', 0),
          (12, 193, 209, ' you,” he said. ', None, None, None, 'unprocessed', None, None, 0),
          (13, 209, 229, 'Marcus said, “Stop,”', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (14, 229, 240, ' and then, ', None, None, None, 'unprocessed', None, None, 0),
          (15, 240, 254, '“right there.”', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (16, 254, 256, '\n\n', None, None, None, 'unprocessed', None, None, 0),
          (17,
           256,
           298,
           '“This one stays,” said Jane, “as it is.”\n\n',
           'Hale',
           None,
           None,
           'done',
           'take5.wav',
           'you',
           0),
          (18, 298, 302, 'one ', None, None, None, 'unprocessed', None, None, 0),
          (19, 302, 321, 'two three four five', 'Jane', None, None, 'unprocessed', None, 'you', 0),
          (20, 321, 333, ' six seven\n\n', None, None, None, 'unprocessed', None, None, 0),
          (21, 333, 355, '“Last words,” he said.', None, None, None, 'done', 'take6.wav', 'ai', 1)],
 'tombstones': ['take3.wav', 'take4.wav']}
