"""Casting Call over the API: suggestions are read-only, and accepting assigns only what was accepted."""

from __future__ import annotations

import importlib
import os

import pytest

TEXT = (
    "The door creaked. \u201cWho goes there?\u201d said Marcus.\n\n"
    "\u201cNobody,\u201d Jane replied. \u201cGo back to sleep.\u201d\n\n"
    "\u201cI heard you,\u201d he said. Marcus said, \u201cStop,\u201d and then, \u201cright there.\u201d"
)


@pytest.fixture
def clean_db(tmp_path):
    os.environ["DB_PATH"] = str(tmp_path / "test_casting_call.db")
    import app.db.core
    importlib.reload(app.db.core)
    app.db.core.init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()
    yield


@pytest.fixture
def client(clean_db):
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture
def chapter(clean_db):
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import sync_chapter_segments

    pid = create_project("Book")
    cid = create_chapter(pid, "One", TEXT)
    sync_chapter_segments(cid, TEXT)
    return {"project_id": pid, "id": cid}


def _rows(chapter):
    """(text, character name or None) for every line, in order, read from the database."""
    from app.db.core import get_connection

    with get_connection() as conn:
        return [
            (row["text_content"].strip(), row["name"])
            for row in conn.execute(
                "SELECT s.text_content, c.name FROM chapter_segments s "
                "LEFT JOIN characters c ON c.id = s.character_id "
                "WHERE s.chapter_id = ? ORDER BY s.segment_order",
                (chapter["id"],),
            )
        ]


def _suggestions(client, chapter):
    response = client.get(f"/api/chapters/{chapter['id']}/casting-suggestions")
    assert response.status_code == 200, response.text
    return response.json()


def _accept(client, chapter, ids):
    return client.post(f"/api/chapters/{chapter['id']}/casting-suggestions/accept", json={"suggestion_ids": ids})


def _by_quote(data):
    return {line["quote"]: line for line in data["lines"]}


def test_a_chapter_with_dialogue_gets_a_proposed_cast_and_nothing_is_assigned(client, chapter):
    before = _rows(chapter)

    data = _suggestions(client, chapter)

    assert data["version"] == 1
    assert data["characters"] == [
        {"name": "Marcus", "character_id": None, "line_count": 2, "unsure_count": 0},
        {"name": "Jane", "character_id": None, "line_count": 2, "unsure_count": 1},
    ]
    assert [(line["quote"], line["name"], line["basis"], line["unsure"]) for line in data["lines"]] == [
        ("\u201cWho goes there?\u201d", "Marcus", "said_name", False),
        ("\u201cNobody,\u201d", "Jane", "name_said", False),
        ("\u201cI heard you,\u201d", "Jane", "pronoun", True),
        ("\u201cStop,\u201d", "Marcus", "name_said", False),
    ]
    assert _rows(chapter) == before and all(name is None for _, name in before)
    assert client.get(f"/api/projects/{chapter['project_id']}/characters").json()["characters"] == []


def test_accepting_assigns_only_the_accepted_quotations(client, chapter):
    lines = _by_quote(_suggestions(client, chapter))

    response = _accept(client, chapter, [lines["\u201cWho goes there?\u201d"]["id"], lines["\u201cStop,\u201d"]["id"]])

    assert response.status_code == 200, response.text
    assert response.json() == {"status": "success", "applied": 2, "skipped": 0, "created_characters": ["Marcus"]}
    assert [row for row in _rows(chapter) if row[1]] == [
        ("\u201cWho goes there?\u201d", "Marcus"),
        ("\u201cStop,\u201d", "Marcus"),
    ]
    # The words around a quotation inside a sentence stay with the narrator.
    assert ("Marcus said,", None) in _rows(chapter)
    assert "".join(text for text, _ in _rows(chapter)).replace(" ", "") == TEXT.replace(" ", "").replace("\n", "")
    characters = client.get(f"/api/projects/{chapter['project_id']}/characters").json()["characters"]
    assert [c["name"] for c in characters] == ["Marcus"], "Jane was not accepted, so she is not created"


def test_running_again_offers_only_what_is_left_and_reuses_the_character(client, chapter):
    first = _by_quote(_suggestions(client, chapter))
    _accept(client, chapter, [first["\u201cWho goes there?\u201d"]["id"]])

    again = _suggestions(client, chapter)

    marcus = next(c for c in again["characters"] if c["name"] == "Marcus")
    assert marcus["character_id"] and marcus["line_count"] == 1
    assert "\u201cWho goes there?\u201d" not in _by_quote(again)
    response = _accept(client, chapter, [_by_quote(again)["\u201cStop,\u201d"]["id"]])
    assert response.json()["created_characters"] == []


def test_a_line_the_user_assigned_is_never_suggested_or_overwritten(client, chapter):
    from app.db.characters import create_character
    from app.db.core import get_connection

    lines = _by_quote(_suggestions(client, chapter))
    stale_id = lines["\u201cNobody,\u201d"]["id"]
    narrator_pick = create_character(chapter["project_id"], "Someone Else")
    with get_connection() as conn:
        conn.execute(
            "UPDATE chapter_segments SET character_id = ? WHERE id = ?",
            (narrator_pick, lines["\u201cNobody,\u201d"]["segment_id"]),
        )
        conn.commit()

    assert "\u201cNobody,\u201d" not in _by_quote(_suggestions(client, chapter))
    response = _accept(client, chapter, [stale_id, lines["\u201cStop,\u201d"]["id"]])

    assert response.json()["applied"] == 1 and response.json()["skipped"] == 1
    assigned = {text: name for text, name in _rows(chapter) if name}
    assert assigned == {"\u201cNobody,\u201d Jane replied.": "Someone Else", "\u201cStop,\u201d": "Marcus"}


def test_a_suggested_name_is_matched_to_a_character_the_book_already_has(client, chapter):
    from app.db.characters import create_character

    reed = create_character(chapter["project_id"], "Marcus Reed")

    data = _suggestions(client, chapter)
    assert data["characters"][0] == {"name": "Marcus Reed", "character_id": reed, "line_count": 2, "unsure_count": 0}
    response = _accept(client, chapter, [_by_quote(data)["\u201cStop,\u201d"]["id"]])

    assert response.json()["created_characters"] == []
    assert ("\u201cStop,\u201d", "Marcus Reed") in _rows(chapter)


def test_ids_that_are_not_suggestions_change_nothing(client, chapter):
    before = _rows(chapter)

    response = _accept(client, chapter, ["made-up:0:5", "nonsense"])

    assert response.status_code == 200
    assert response.json() == {"status": "success", "applied": 0, "skipped": 2, "created_characters": []}
    assert _rows(chapter) == before


@pytest.mark.parametrize("body", [{}, {"suggestion_ids": []}, {"suggestion_ids": "all"}, {"suggestion_ids": [1, 2]}])
def test_an_accept_that_names_nothing_is_refused(client, chapter, body):
    response = client.post(f"/api/chapters/{chapter['id']}/casting-suggestions/accept", json=body)

    assert response.status_code == 400


def test_a_chapter_that_changes_between_reading_and_saving_is_left_alone(client, chapter):
    from unittest.mock import patch

    from app.domain.chapters import casting_call
    from app.db.core import get_connection

    lines = _by_quote(_suggestions(client, chapter))
    real_read = casting_call._read

    def read_then_someone_else_edits(chapter_id):
        state = real_read(chapter_id)
        with get_connection() as conn:
            conn.execute(
                "UPDATE chapter_segments SET speaker_profile_name = 'Other Tab' WHERE id = ?",
                (lines["\u201cStop,\u201d"]["segment_id"],),
            )
            conn.commit()
        return state

    # The real read runs; the wrapper only adds another tab's edit at the one
    # moment that matters, between the read and the save.
    with patch.object(casting_call, "_read", side_effect=read_then_someone_else_edits):
        response = _accept(client, chapter, [lines["\u201cStop,\u201d"]["id"]])

    assert response.status_code == 409
    assert all(name is None for _, name in _rows(chapter))
    with get_connection() as conn:
        left_behind = [row["name"] for row in conn.execute("SELECT name FROM characters")]
    assert left_behind == [], "a refused accept must not add to the cast"


def test_an_unknown_chapter_is_not_found(client, clean_db):
    assert client.get("/api/chapters/no-such-chapter/casting-suggestions").status_code == 404
    assert client.post(
        "/api/chapters/no-such-chapter/casting-suggestions/accept", json={"suggestion_ids": ["a:0:1"]}
    ).status_code == 404
