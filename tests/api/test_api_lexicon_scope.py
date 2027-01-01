"""Pronunciation entries for a book, a series or every book: the most specific wins."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app as fastapi_app
from app.db import lexicon
from app.db.projects import create_project
from app.orchestration.tasks.synthesis import SynthesisTask
from studio_plugin_sdk.text import apply_lexicon


@pytest.fixture(autouse=True)
def empty_lexicon(clean_storage):
    """Global entries outlive their book, so they are cleared around each test."""
    from app.db.core import get_connection

    def clear():
        with get_connection() as conn:
            conn.execute("DELETE FROM lexicon")
            conn.commit()

    clear()
    yield
    clear()


@pytest.fixture
def client():
    return TestClient(fastapi_app)


@pytest.fixture
def books(clean_storage):
    return {
        "one": create_project("Saga One", series="The Saga"),
        "two": create_project("Saga Two", series="  the  saga "),
        "other": create_project("Another Series Book", series="Elsewhere"),
        "alone": create_project("Standalone"),
    }


def _add(client, book, word, replacement, scope=None):
    data = {"word": word, "replacement": replacement}
    if scope:
        data["scope"] = scope
    return client.post(f"/api/projects/{book}/lexicon", data=data)


def _spoken(book, text):
    return apply_lexicon(text, lexicon.get_lexicon(book))


def test_an_entry_is_for_its_book_alone_unless_told_otherwise(client, books):
    assert _add(client, books["one"], "Rowan", "ROH-an").status_code == 200

    assert _spoken(books["one"], "Rowan ran.") == "ROH-an ran."
    assert _spoken(books["two"], "Rowan ran.") == "Rowan ran."
    entry = client.get(f"/api/projects/{books['one']}/lexicon").json()["entries"][0]
    assert entry["scope"] == "book" and entry["active"] is True


def test_a_series_entry_reaches_every_book_of_that_series_only(client, books):
    assert _add(client, books["one"], "Rowan", "ROH-an", "series").status_code == 200

    assert _spoken(books["one"], "Rowan ran.") == "ROH-an ran."
    assert _spoken(books["two"], "Rowan ran.") == "ROH-an ran."
    assert _spoken(books["other"], "Rowan ran.") == "Rowan ran."
    assert _spoken(books["alone"], "Rowan ran.") == "Rowan ran."


def test_a_global_entry_reaches_every_book(client, books):
    assert _add(client, books["alone"], "Rowan", "ROH-an", "global").status_code == 200

    for book in books.values():
        assert _spoken(book, "Rowan ran.") == "ROH-an ran."


def test_the_most_specific_entry_wins(client, books):
    _add(client, books["other"], "Rowan", "GLOBAL", "global")
    _add(client, books["two"], "Rowan", "SERIES", "series")
    _add(client, books["one"], "rowan", "BOOK")

    assert _spoken(books["one"], "Rowan ran.") == "BOOK ran."
    assert _spoken(books["two"], "Rowan ran.") == "SERIES ran."
    assert _spoken(books["other"], "Rowan ran.") == "GLOBAL ran."
    assert _spoken(books["alone"], "Rowan ran.") == "GLOBAL ran."


def test_the_list_shows_every_entry_that_reaches_the_book_and_which_one_applies(client, books):
    _add(client, books["other"], "Rowan", "GLOBAL", "global")
    _add(client, books["two"], "Rowan", "SERIES", "series")
    _add(client, books["one"], "Rowan", "BOOK")

    body = client.get(f"/api/projects/{books['one']}/lexicon").json()

    assert body["series"] == "The Saga"
    assert {(e["scope"], e["replacement"], e["active"]) for e in body["entries"]} == {
        ("global", "GLOBAL", False), ("series", "SERIES", False), ("book", "BOOK", True),
    }
    assert client.get(f"/api/projects/{books['alone']}/lexicon").json()["series"] is None


def test_a_word_fixed_once_changes_every_occurrence_on_the_next_render(client, books):
    _add(client, books["one"], "Rowan", "ROH-an", "series")
    task = SynthesisTask(
        task_id="t1", project_id=books["two"], chapter_id="c1", engine_id="localvox",
        script_text="Rowan ran. \"Rowan!\" she cried, and rowan turned.", output_path="/tmp/unused.wav",
    )

    request = task.to_bridge_request()

    assert request["script_text"] == "ROH-an ran. \"ROH-an!\" she cried, and ROH-an turned."


def test_the_same_word_may_exist_once_per_scope(client, books):
    assert _add(client, books["one"], "Rowan", "a", "series").status_code == 200
    assert _add(client, books["two"], "rowan", "b", "series").status_code == 400
    assert _add(client, books["other"], "Rowan", "c", "series").status_code == 200
    assert _add(client, books["one"], "Rowan", "d", "global").status_code == 200
    assert _add(client, books["alone"], "ROWAN", "e", "global").status_code == 400
    assert _add(client, books["one"], "Rowan", "f").status_code == 200
    assert _add(client, books["two"], "Rowan", "g").status_code == 200


def test_a_series_entry_needs_a_book_in_a_series(client, books):
    response = _add(client, books["alone"], "Rowan", "ROH-an", "series")

    assert response.status_code == 400
    assert "series" in response.json()["message"]
    assert lexicon.get_lexicon(books["alone"]) == []


def test_an_unknown_scope_is_refused(client, books):
    assert _add(client, books["one"], "Rowan", "ROH-an", "galaxy").status_code == 400


def test_entries_from_before_scopes_read_as_book_entries(client, books):
    from app.db.core import get_connection

    with get_connection() as conn:
        conn.execute(
            "INSERT INTO lexicon (id, project_id, word, replacement, created_at) VALUES ('old', ?, 'vale', 'VAYL', 1)",
            (books["one"],),
        )
        conn.commit()

    entries = client.get(f"/api/projects/{books['one']}/lexicon").json()["entries"]
    assert [(e["id"], e["scope"]) for e in entries] == [("old", "book")]
    assert _spoken(books["two"], "the vale") == "the vale"


# --- Test render -------------------------------------------------------------


@pytest.fixture
def queued():
    with patch("app.api.routers.projects_lexicon.queue_scratch_renders") as queue:
        from fastapi.responses import JSONResponse
        queue.return_value = JSONResponse({"status": "ok", "results": []})
        yield queue


def test_a_respelling_is_tested_in_the_books_own_voice(client, clean_storage, queued):
    book = create_project("Voiced", speaker_profile_name="Aria")

    response = client.post(f"/api/projects/{book}/lexicon/preview", json={"text": "  ROH-an  "})

    assert response.status_code == 200
    args, kwargs = queued.call_args
    assert args[:2] == ("ROH-an", ["Aria"])
    assert kwargs["allow_cloud"] is False and kwargs["label"] == "Pronunciation test"


def test_a_cloud_test_is_only_allowed_by_a_real_true(client, clean_storage, queued):
    book = create_project("Voiced", speaker_profile_name="Aria")

    client.post(f"/api/projects/{book}/lexicon/preview", json={"text": "ROH-an", "allow_cloud": "yes"})
    assert queued.call_args.kwargs["allow_cloud"] is False
    client.post(f"/api/projects/{book}/lexicon/preview", json={"text": "ROH-an", "allow_cloud": True})
    assert queued.call_args.kwargs["allow_cloud"] is True


def test_a_test_falls_back_to_the_default_voice(client, clean_storage, queued):
    book = create_project("No voice")
    with patch("app.api.routers.projects_lexicon.get_settings", return_value={"default_speaker_profile": "Bram"}):
        client.post(f"/api/projects/{book}/lexicon/preview", json={"text": "ROH-an"})

    assert queued.call_args.args[1] == ["Bram"]


def test_a_test_with_no_voice_or_no_text_queues_nothing(client, clean_storage, queued):
    book = create_project("No voice")
    with patch("app.api.routers.projects_lexicon.get_settings", return_value={}):
        assert client.post(f"/api/projects/{book}/lexicon/preview", json={"text": "ROH-an"}).status_code == 400
    voiced = create_project("Voiced", speaker_profile_name="Aria")
    assert client.post(f"/api/projects/{voiced}/lexicon/preview", json={"text": "  "}).status_code == 400
    assert client.post(f"/api/projects/{voiced}/lexicon/preview", json={"text": "x" * 501}).status_code == 400
    assert client.post("/api/projects/nope/lexicon/preview", json={"text": "a"}).status_code == 404
    queued.assert_not_called()
