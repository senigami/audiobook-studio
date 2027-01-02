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

    assert data["version"] == 2
    assert data["characters"] == [
        {"name": "Marcus", "character_id": None, "line_count": 2, "unsure_count": 0},
        {"name": "Jane", "character_id": None, "line_count": 2, "unsure_count": 1},
    ]
    assert [(line["quote"], line["name"], line["basis"], line["needs_review"]) for line in data["lines"]] == [
        ("\u201cWho goes there?\u201d", "Marcus", "text", False),
        ("\u201cNobody,\u201d", "Jane", "text", False),
        ("\u201cI heard you,\u201d", "Jane", "pronoun", True),
        ("\u201cStop,\u201d", "Marcus", "text", False),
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


def test_a_suggestion_seen_for_one_name_never_assigns_another(client, chapter):
    from app.db.core import get_connection

    seen = _by_quote(_suggestions(client, chapter))["\u201cWho goes there?\u201d"]
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET text_content = REPLACE(text_content, 'Marcus', 'Martin')")
        conn.commit()

    response = _accept(client, chapter, [seen["id"]])

    assert response.status_code == 200, response.text
    assert {name for _, name in _rows(chapter)} == {None}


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


def test_an_unsure_guess_is_not_accepted_without_a_chosen_speaker_and_is_never_stored(client, chapter):
    line = _by_quote(_suggestions(client, chapter))["\u201cI heard you,\u201d"]
    before = _rows(chapter)

    response = _accept(client, chapter, [line["id"]])

    assert response.json() == {"status": "success", "applied": 0, "skipped": 1, "created_characters": []}
    assert _rows(chapter) == before
    view = client.get(f"/api/chapters/{chapter['id']}/script-view").json()
    assert {(span["basis"], span["needs_review"]) for span in view["spans"]} == {("", False)}


def test_the_likely_speakers_come_with_the_guess_first(client, chapter):
    line = _by_quote(_suggestions(client, chapter))["\u201cI heard you,\u201d"]

    assert line["pronoun"] == "he"
    assert [person["name"] for person in line["likely"]] == ["Jane", "Marcus"]


def _choose(client, chapter, line, choice):
    return client.post(
        f"/api/chapters/{chapter['id']}/casting-suggestions/accept",
        json={"suggestion_ids": [line["id"]], "choices": {line["id"]: choice}},
    )


def test_a_chosen_speaker_replaces_the_guess_and_is_stored_as_the_persons(client, chapter):
    line = _by_quote(_suggestions(client, chapter))["\u201cI heard you,\u201d"]

    response = _choose(client, chapter, line, {"name": "Captain Hale"})

    assert response.json()["created_characters"] == ["Captain Hale"]
    assert ("\u201cI heard you,\u201d", "Captain Hale") in _rows(chapter)
    view = client.get(f"/api/chapters/{chapter['id']}/script-view").json()
    spoken = next(span for span in view["spans"] if "I heard you" in span["text"])
    assert (spoken["basis"], spoken["needs_review"]) == ("you", False)


def test_a_typed_name_means_that_name_and_not_a_longer_one_that_contains_it(client, chapter):
    from app.db.characters import create_character

    create_character(chapter["project_id"], "Ann Marie")
    line = _by_quote(_suggestions(client, chapter))["\u201cI heard you,\u201d"]

    response = _choose(client, chapter, line, {"name": "Ann"})

    assert response.json()["created_characters"] == ["Ann"]


def test_a_chosen_cast_member_who_is_gone_assigns_nothing(client, chapter):
    line = _by_quote(_suggestions(client, chapter))["\u201cStop,\u201d"]
    before = _rows(chapter)

    response = _choose(client, chapter, line, {"character_id": "deleted"})

    assert response.json()["skipped"] == 1 and _rows(chapter) == before


@pytest.mark.parametrize("choice", [{}, {"name": " "}, {"name": "x" * 81}, {"id": "y"}, "Ann"])
def test_a_choice_that_names_nobody_is_refused(client, chapter, choice):
    line = _by_quote(_suggestions(client, chapter))["\u201cStop,\u201d"]

    assert _choose(client, chapter, line, choice).status_code == 400


def _mark(client, chapter, fragment, **fields):
    view = client.get(f"/api/chapters/{chapter['id']}/script-view").json()
    span = next(span for span in view["spans"] if fragment in span["text"])
    response = client.put(f"/api/chapters/{chapter['id']}/script-view/assignments", json={
        "base_revision_id": view["base_revision_id"],
        "assignments": [{"span_ids": [span["id"]], **fields}],
    })
    assert response.status_code == 200, response.text


def test_a_line_sent_as_unresolved_shows_as_unsure_without_any_dialogue_tag(client, chapter):
    _mark(client, chapter, "The door creaked", basis="empty", needs_review=True)

    data = _suggestions(client, chapter)

    line = _by_quote(data)["The door creaked."]
    assert (line["name"], line["basis"], line["needs_review"]) == (None, "", True)
    assert _accept(client, chapter, [line["id"]]).json()["applied"] == 0

    assert _choose(client, chapter, line, {"name": "Marcus"}).json()["applied"] == 1
    assert ("The door creaked.", "Marcus") in _rows(chapter)


def test_a_tagged_line_sent_as_unresolved_stays_unsure(client, chapter):
    _mark(client, chapter, "Who goes there", basis="ai", needs_review=True)

    line = _by_quote(_suggestions(client, chapter))["\u201cWho goes there?\u201d"]

    assert (line["name"], line["needs_review"]) == ("Marcus", True)


def test_a_line_a_person_decided_is_not_offered_again(client, chapter):
    _mark(client, chapter, "Who goes there", basis="you")

    assert "\u201cWho goes there?\u201d" not in _by_quote(_suggestions(client, chapter))


def test_a_whole_large_chapter_is_accepted_in_one_request(client, clean_db):
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import sync_chapter_segments

    text = "\n\n".join(f"\u201cLine {n},\u201d said Marcus." for n in range(2001))
    pid = create_project("Long Book")
    cid = create_chapter(pid, "One", text)
    sync_chapter_segments(cid, text)
    large = {"project_id": pid, "id": cid}
    ids = [line["id"] for line in _suggestions(client, large)["lines"]]
    assert len(ids) == 2001

    response = _accept(client, large, ids)

    assert response.status_code == 200, response.text
    assert response.json()["applied"] == 2001
    assert sum(1 for _, name in _rows(large) if name == "Marcus") == 2001


def test_a_read_that_fails_after_the_save_keeps_the_characters_the_lines_use(client, chapter, monkeypatch):
    import sqlite3

    from app.domain.chapters import casting_call, operations

    ids = [line["id"] for line in _suggestions(client, chapter)["lines"] if not line["needs_review"]]

    def unreadable(_chapter_id):
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(operations, "get_script_view_payload", unreadable)

    with pytest.raises(sqlite3.OperationalError):
        casting_call.accept_casting_suggestions(chapter["id"], ids)

    assert any(name for _, name in _rows(chapter))
    assert _dangling_speakers(chapter) == []


def _dangling_speakers(chapter):
    from app.db.core import get_connection

    with get_connection() as conn:
        return conn.execute(
            "SELECT id FROM chapter_segments WHERE chapter_id = ? AND character_id IS NOT NULL "
            "AND character_id NOT IN (SELECT id FROM characters)",
            (chapter["id"],),
        ).fetchall()


def _hold_lock(chapter_id):
    import time

    from app.db.core import get_connection

    with get_connection() as conn:
        conn.execute(
            "INSERT INTO chapter_locks (chapter_id, held_by, acquired_at) VALUES (?, 'segment_gc', ?)",
            (chapter_id, time.time()),
        )
        conn.commit()


@pytest.mark.parametrize("route", ["save", "accept", "compact"])
def test_a_chapter_being_updated_answers_409(client, chapter, route):
    from app.db.segments import get_chapter_segments

    base = f"/api/chapters/{chapter['id']}"
    ids = [line["id"] for line in _suggestions(client, chapter)["lines"] if not line["needs_review"]]
    first = get_chapter_segments(chapter["id"])[0]["id"]
    if route == "compact":
        # Two short neighbours in one voice, so there is a join to make.
        assert client.post(f"/api/segments/{first}/split", json={"offset": 4}).status_code == 200
    before = _rows(chapter)
    _hold_lock(chapter["id"])

    if route == "save":
        response = client.put(
            f"{base}/script-view/assignments",
            json={"assignments": [{"span_ids": [first], "character_id": None}]},
        )
    elif route == "accept":
        response = _accept(client, chapter, ids)
    else:
        response = client.post(f"{base}/script-view/compact", json={})

    assert response.status_code == 409, response.text
    body = response.json()
    assert (body.get("message") or body.get("detail")) == (
        "This chapter is busy with another change. Try again in a moment."
    )
    assert _rows(chapter) == before


def test_other_requests_are_answered_while_an_accept_is_running(clean_db, chapter, monkeypatch):
    import asyncio
    import threading

    import httpx

    from app.api.web import app as fastapi_app
    from app.domain.chapters import casting_call

    entered, release = threading.Event(), threading.Event()
    real = casting_call.accept_casting_suggestions

    def held_open(*args):
        entered.set()
        release.wait(timeout=5)  # only reached in full when the test cannot run, i.e. the loop is blocked
        return real(*args)

    monkeypatch.setattr(casting_call, "accept_casting_suggestions", held_open)
    url = f"/api/chapters/{chapter['id']}/casting-suggestions"

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=fastapi_app), base_url="http://testserver") as client:
            listed = await client.get(url)
            ids = [line["id"] for line in listed.json()["lines"]][:1]
            accept = asyncio.create_task(client.post(f"{url}/accept", json={"suggestion_ids": ids}))
            await asyncio.get_running_loop().run_in_executor(None, entered.wait, 5)
            other = await client.get(url)
            answered_during_accept = not accept.done()
            release.set()
            return other, answered_during_accept, await accept

    other, answered_during_accept, accepted = asyncio.run(scenario())

    assert answered_during_accept
    assert other.status_code == 200
    assert accepted.status_code == 200, accepted.text


def test_an_accept_that_is_refused_never_takes_back_a_speaker_another_accept_saved(client, chapter, monkeypatch):
    import threading

    from app.domain.chapters import casting_call
    from app.domain.chapters.helpers import RevisionMismatch

    line = _by_quote(_suggestions(client, chapter))["\u201cWho goes there?\u201d"]["id"]
    real_save = casting_call.save_script_assignments
    other_result = []
    other = threading.Thread(
        target=lambda: other_result.append(casting_call.accept_casting_suggestions(chapter["id"], [line]))
    )

    def refused_while_the_other_runs(*_args, **_kwargs):
        monkeypatch.setattr(casting_call, "save_script_assignments", real_save)
        other.start()
        other.join(timeout=0.5)
        raise RevisionMismatch("old", "new")

    monkeypatch.setattr(casting_call, "save_script_assignments", refused_while_the_other_runs)
    with pytest.raises(RevisionMismatch):
        casting_call.accept_casting_suggestions(chapter["id"], [line])
    other.join(timeout=10)

    assert other_result and other_result[0]["applied"] == 1
    assert [name for _, name in _rows(chapter) if name] == ["Marcus"]
    assert _dangling_speakers(chapter) == []


def test_a_refused_accept_keeps_a_new_character_a_cast_save_has_since_used(client, chapter, monkeypatch):
    from app.db.characters import get_characters
    from app.domain.chapters import casting_call
    from app.domain.chapters.helpers import RevisionMismatch

    line = _by_quote(_suggestions(client, chapter))["\u201cWho goes there?\u201d"]["id"]
    real_save = casting_call.save_script_assignments

    def cast_save_then_refused(chapter_id, *, assignments, range_assignments, base_revision_id, **_kwargs):
        real_save(chapter_id, assignments=assignments, range_assignments=range_assignments,
                  base_revision_id=base_revision_id)
        raise RevisionMismatch("old", "new")

    monkeypatch.setattr(casting_call, "save_script_assignments", cast_save_then_refused)
    with pytest.raises(RevisionMismatch):
        casting_call.accept_casting_suggestions(chapter["id"], [line])

    assert [name for _, name in _rows(chapter) if name] == ["Marcus"]
    assert [c["name"] for c in get_characters(chapter["project_id"])] == ["Marcus"]
