"""GET /api/voices/usage: which books use each voice profile (#548).

The voice editor header says "Used in N books". A book uses a profile when it
is the book voice, a chapter voice, a character's voice or one line's voice.
"""

# Fixture from the shared fixture file: voices_root + client + clean_db
from tests.api.api_voices_fixtures import *  # noqa: F401,F403


def _book(name: str, voice: str | None = None) -> str:
    from app.db.projects import create_project
    return create_project(name, speaker_profile_name=voice)


def test_usage_counts_every_place_a_book_can_name_a_voice(client, clean_db):
    from app.db.chapters import create_chapter, update_chapter
    from app.db.characters import create_character
    from app.db.core import get_connection

    book_voice = _book("Book voice", "Aria")
    chapter_voice = _book("Chapter voice")
    cid = create_chapter(chapter_voice, "C1", "T1")
    update_chapter(cid, speaker_profile_name="Aria - Warm")
    character_voice = _book("Character voice")
    create_character(character_voice, "Ann", speaker_profile_name="Aria")
    line_voice = _book("Line voice")
    line_chapter = create_chapter(line_voice, "C1", "T1")
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO chapter_segments (id, chapter_id, segment_order, text_content, speaker_profile_name) VALUES (?, ?, ?, ?, ?)",
            ("seg-1", line_chapter, 0, "Hello.", "Bram"),
        )
        conn.commit()
    _book("No voice")

    res = client.get("/api/voices/usage")

    assert res.status_code == 200
    body = res.json()
    assert body["version"] == 1
    assert sorted(body["profiles"]["Aria"]) == sorted([book_voice, character_voice])
    assert body["profiles"]["Aria - Warm"] == [chapter_voice]
    assert body["profiles"]["Bram"] == [line_voice]
    assert set(body["profiles"]) == {"Aria", "Aria - Warm", "Bram"}


def test_a_book_that_names_a_voice_twice_counts_once(client, clean_db):
    from app.db.characters import create_character

    book = _book("Twice", "Cora")
    create_character(book, "Ann", speaker_profile_name="Cora")

    assert client.get("/api/voices/usage").json()["profiles"] == {"Cora": [book]}


def test_usage_is_not_mistaken_for_a_voice_id(client, clean_db):
    # /usage is declared before /{voice_id}, so it never 404s as "Voice not found".
    res = client.get("/api/voices/usage")
    assert res.status_code == 200
    assert res.json() == {"version": 1, "profiles": {}}
