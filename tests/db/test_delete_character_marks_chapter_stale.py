"""#574: deleting a character marks the chapters its lines were in as stale."""
from __future__ import annotations

import time

from app.db.chapters import create_chapter
from app.db.characters import create_character, delete_character
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.reconcile import chapter_audio_is_stale
from app.db.segments import get_chapter_segments


def _chapter_row(chapter_id: str) -> dict:
    with get_connection() as conn:
        return dict(conn.execute(
            "SELECT audio_status, audio_file_path, audio_generated_at, text_last_modified FROM chapters WHERE id = ?",
            (chapter_id,),
        ).fetchone())


def _rendered_chapter(project_id: str, title: str, character_id: str | None) -> str:
    chapter_id = create_chapter(project_id, title, text_content="One line. Two lines.")
    line_id = get_chapter_segments(chapter_id)[0]["id"]
    rendered_at = time.time() + 5
    with get_connection() as conn:
        if character_id:
            conn.execute("UPDATE chapter_segments SET character_id = ? WHERE id = ?", (character_id, line_id))
        conn.execute(
            "UPDATE chapter_segments SET audio_status = 'done', audio_file_path = id || '.wav' WHERE chapter_id = ?",
            (chapter_id,),
        )
        conn.execute(
            "UPDATE chapters SET audio_status = 'done', audio_file_path = 'chapter.wav', audio_generated_at = ? WHERE id = ?",
            (rendered_at, chapter_id),
        )
        conn.commit()
    return chapter_id


def test_deleting_a_character_marks_its_chapters_stale(monkeypatch):
    """R1: before the fix the lines were reset but the chapter stayed done and
    current, so it could be assembled with audio that no longer matched its cast."""
    project_id = create_project("Cast")
    character_id = create_character(project_id, "Ava", speaker_profile_name="Ava Voice")
    spoken = _rendered_chapter(project_id, "Spoken", character_id)
    untouched = _rendered_chapter(project_id, "Untouched", None)

    # The deletion happens after the render, as it would for a real user.
    later = time.time() + 60
    monkeypatch.setattr("app.db.characters.time.time", lambda: later)
    assert delete_character(character_id)

    row = _chapter_row(spoken)
    assert row["audio_status"] == "unprocessed"
    assert chapter_audio_is_stale(row["text_last_modified"], row["audio_generated_at"])
    # Stale, not gone: the file and its render time stay until a re-render (#527).
    assert row["audio_file_path"] == "chapter.wav"

    other = _chapter_row(untouched)
    assert other["audio_status"] == "done"
    assert not chapter_audio_is_stale(other["text_last_modified"], other["audio_generated_at"])
