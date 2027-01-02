"""Who says each line and how that was decided (#810), over the script-view API."""

from __future__ import annotations

import importlib
import os

import pytest

TEXT = (
    "The door creaked open.\n\n"
    "\u201cWho goes there?\u201d\n\n"
    "Then a voice said, \u201cnobody at all\u201d and the lamp guttered."
)


@pytest.fixture
def client(tmp_path):
    os.environ["DB_PATH"] = str(tmp_path / "test_speaker_record.db")
    import app.db.core
    importlib.reload(app.db.core)
    app.db.core.init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()

    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture
def book(client):
    from app.db.chapters import create_chapter
    from app.db.characters import create_character
    from app.db.projects import create_project
    from app.db.segments import sync_chapter_segments

    pid = create_project("Book")
    cid = create_chapter(pid, "One", TEXT)
    sync_chapter_segments(cid, TEXT)
    return {"id": cid, "project_id": pid, "ann": create_character(pid, "Ann"), "ben": create_character(pid, "Ben")}


def _view(client, book):
    response = client.get(f"/api/chapters/{book['id']}/script-view")
    assert response.status_code == 200, response.text
    return response.json()


def _line(view, fragment):
    return next(span for span in view["spans"] if fragment in span["text"])


def _put(client, book, fragment, **fields):
    view = _view(client, book)
    return client.put(f"/api/chapters/{book['id']}/script-view/assignments", json={
        "base_revision_id": view["base_revision_id"],
        "assignments": [{"span_ids": [_line(view, fragment)["id"]], **fields}],
    })


def _record(client, book, fragment):
    line = _line(_view(client, book), fragment)
    return line["character_id"], line["basis"], line["needs_review"]


def _give_audio(book, fragment, filename="kept.wav"):
    from app.db.core import get_connection

    with get_connection() as conn:
        conn.execute(
            "UPDATE chapter_segments SET audio_status = 'done', audio_file_path = ? "
            "WHERE chapter_id = ? AND text_content LIKE ?",
            (filename, book["id"], f"%{fragment}%"),
        )
        conn.commit()


def _audio(book, fragment):
    from app.db.core import get_connection

    with get_connection() as conn:
        return conn.execute(
            "SELECT audio_file_path FROM chapter_segments WHERE chapter_id = ? AND text_content LIKE ?",
            (book["id"], f"%{fragment}%"),
        ).fetchone()[0]


def test_an_existing_book_reads_with_an_empty_record(client, book):
    assert {(span["basis"], span["needs_review"]) for span in _view(client, book)["spans"]} == {("", False)}


def test_an_unresolved_line_is_kept_and_a_later_hand_choice_settles_it(client, book):
    assert _put(client, book, "Who goes", basis="pronoun", needs_review=True).status_code == 200
    assert _record(client, book, "Who goes") == (None, "pronoun", True)

    assert _put(client, book, "Who goes", character_id=book["ann"]).status_code == 200

    assert _record(client, book, "Who goes") == (book["ann"], "you", False)


@pytest.mark.parametrize("sent", [{"basis": "empty"}, {"basis": ""}, {"basis": "ai"}, {"needs_review": True}])
def test_a_line_sent_without_a_speaker_as_unresolved_needs_review(client, book, sent):
    assert _put(client, book, "Who goes", **sent).status_code == 200

    assert _record(client, book, "Who goes")[2] is True


def test_narration_sent_as_settled_does_not_need_review(client, book):
    _put(client, book, "door creaked", basis="text", needs_review=False)

    assert _record(client, book, "door creaked") == (None, "text", False)


def test_something_automatic_never_replaces_a_persons_choice(client, book):
    _put(client, book, "Who goes", character_id=book["ann"])
    _give_audio(book, "Who goes")

    for sent in (
        {"character_id": book["ben"], "basis": "ai"},
        {"basis": "empty", "needs_review": True},
        {"character_id": book["ben"], "needs_review": False},
    ):
        assert _put(client, book, "Who goes", **sent).status_code == 200

    assert _record(client, book, "Who goes") == (book["ann"], "you", False)
    assert _audio(book, "Who goes") == "kept.wav"


def test_changing_only_the_record_keeps_the_audio(client, book):
    _put(client, book, "Who goes", character_id=book["ann"], basis="ai")
    _give_audio(book, "Who goes")

    _put(client, book, "Who goes", character_id=book["ann"], basis="text")

    assert _record(client, book, "Who goes") == (book["ann"], "text", False)
    assert _audio(book, "Who goes") == "kept.wav"


def test_a_cue_edit_does_not_claim_a_guess_as_a_persons_choice(client, book):
    _put(client, book, "Who goes", character_id=book["ann"], basis="ai")

    _put(client, book, "Who goes", character_id=book["ann"], performance_data=None)

    assert _record(client, book, "Who goes") == (book["ann"], "ai", False)


@pytest.mark.parametrize("sent", [{"basis": "guess"}, {"needs_review": True, "character_id": "x"},
                                  {"needs_review": True, "basis": "you"}])
def test_a_record_that_makes_no_sense_is_refused_and_nothing_changes(client, book, sent):
    before = _view(client, book)

    assert _put(client, book, "Who goes", **sent).status_code == 422
    assert _view(client, book) == before


def _put_range(client, book, quote, **fields):
    view = _view(client, book)
    line = _line(view, quote)
    start = line["text"].index(quote) - 1
    return client.put(f"/api/chapters/{book['id']}/script-view/assignments", json={
        "base_revision_id": view["base_revision_id"],
        "assignments": [],
        "range_assignments": [{
            "start_span_id": line["id"], "start_offset": start,
            "end_span_id": line["id"], "end_offset": start + len(quote) + 2, **fields,
        }],
    })


def test_an_unresolved_quotation_inside_a_sentence_is_marked_on_its_own_and_then_settled(client, book):
    assert _put_range(client, book, "nobody at all", basis="pronoun", needs_review=True).status_code == 200
    flagged = [s["text"].strip() for s in _view(client, book)["spans"] if s["needs_review"]]
    assert flagged == ["\u201cnobody at all\u201d"]

    assert _put_range(client, book, "nobody at all", character_id=book["ben"]).status_code == 200

    assert _record(client, book, "nobody at all") == (book["ben"], "you", False)
    assert [s for s in _view(client, book)["spans"] if s["needs_review"]] == []


def test_marking_part_of_a_rendered_line_never_splits_it_and_loses_its_audio(client, book):
    _give_audio(book, "nobody at all")
    count = len(_view(client, book)["spans"])

    assert _put_range(client, book, "nobody at all", basis="pronoun", needs_review=True).status_code == 200

    assert len(_view(client, book)["spans"]) == count
    assert _audio(book, "nobody at all") == "kept.wav"


def test_splitting_a_line_keeps_its_record_on_both_halves(client, book):
    _put(client, book, "door creaked", basis="ai", needs_review=True)
    line = _line(_view(client, book), "door creaked")

    assert client.post(f"/api/segments/{line['id']}/split", json={"offset": 9}).status_code == 200

    halves = [_record(client, book, "The door")[1:], _record(client, book, "creaked")[1:]]
    assert halves == [("ai", True), ("ai", True)]


def test_an_unsure_line_is_not_merged_into_the_narration_beside_it(client, book):
    line = _line(_view(client, book), "door creaked")
    client.post(f"/api/segments/{line['id']}/split", json={"offset": 9})
    _put(client, book, "creaked open", basis="pronoun", needs_review=True)

    response = client.post(f"/api/chapters/{book['id']}/script-view/compact", json={})

    assert response.status_code == 200, response.text
    assert _record(client, book, "creaked open")[2] is True
    assert _record(client, book, "The door")[2] is False


def test_the_line_routes_record_a_hand_choice(client, book):
    _put(client, book, "Who goes", basis="pronoun", needs_review=True)
    line = _line(_view(client, book), "Who goes")

    client.put(f"/api/segments/{line['id']}", json={"character_id": book["ann"]})
    assert _record(client, book, "Who goes") == (book["ann"], "you", False)

    client.post("/api/segments/bulk-update", json={"segment_ids": [line["id"]], "updates": {"character_id": None}})
    assert _record(client, book, "Who goes") == (None, "", False)


def test_deleting_the_character_clears_the_record(client, book):
    from app.db.characters import delete_character

    _put(client, book, "Who goes", character_id=book["ann"])

    delete_character(book["ann"])

    assert _record(client, book, "Who goes") == (None, "", False)


def test_editing_the_chapter_text_keeps_the_record_of_lines_that_survive(client, book):
    from app.db.chapters import update_chapter

    _put(client, book, "Who goes", basis="pronoun", needs_review=True)

    update_chapter(book["id"], text_content=TEXT + "\n\nA new last line.")

    assert _record(client, book, "Who goes") == (None, "pronoun", True)
    assert _record(client, book, "new last line") == (None, "", False)


def test_settling_a_rendered_line_never_joins_it_to_its_neighbour_and_loses_the_audio(client, book):
    line = _line(_view(client, book), "door creaked")
    client.post(f"/api/segments/{line['id']}/split", json={"offset": 9})
    _put(client, book, "creaked open", basis="pronoun", needs_review=True)
    _give_audio(book, "The door")
    _give_audio(book, "creaked open", "kept-too.wav")
    half = _line(_view(client, book), "creaked open")

    response = client.put(f"/api/chapters/{book['id']}/script-view/assignments", json={
        "assignments": [],
        "range_assignments": [{
            "start_span_id": half["id"], "start_offset": 0,
            "end_span_id": half["id"], "end_offset": len(half["text"]),
            "basis": "text", "needs_review": False,
        }],
    })

    assert response.status_code == 200, response.text
    assert _record(client, book, "creaked open") == (None, "text", False)
    assert (_audio(book, "The door"), _audio(book, "creaked open")) == ("kept.wav", "kept-too.wav")


def test_a_later_entry_for_the_same_line_respects_an_earlier_hand_choice(client, book):
    view = _view(client, book)
    span = [_line(view, "Who goes")["id"]]

    response = client.put(f"/api/chapters/{book['id']}/script-view/assignments", json={
        "base_revision_id": view["base_revision_id"],
        "assignments": [
            {"span_ids": span, "character_id": book["ann"], "basis": "you"},
            {"span_ids": span, "character_id": book["ben"], "basis": "ai"},
        ],
    })

    assert response.status_code == 200, response.text
    assert _record(client, book, "Who goes") == (book["ann"], "you", False)


def test_an_automatic_write_leaves_the_cue_on_a_line_a_person_chose(client, book):
    _put(client, book, "Who goes", character_id=book["ann"], performance_data={"kind": "dialogue"})
    assert _line(_view(client, book), "Who goes")["performance_data"]
    before = _line(_view(client, book), "Who goes")["performance_data"]

    _put(client, book, "Who goes", character_id=book["ben"], basis="ai", performance_data=None)

    assert before
    assert _line(_view(client, book), "Who goes")["performance_data"] == before


@pytest.mark.parametrize("route", ["line", "bulk"])
def test_a_cue_edit_on_the_line_routes_is_not_a_speaker_choice(client, book, route):
    _put(client, book, "Who goes", character_id=book["ann"], basis="ai")
    line = _line(_view(client, book), "Who goes")
    updates = {"character_id": book["ann"], "performance_data": None}

    if route == "line":
        assert client.put(f"/api/segments/{line['id']}", json=updates).status_code == 200
    else:
        body = {"segment_ids": [line["id"]], "updates": updates}
        assert client.post("/api/segments/bulk-update", json=body).status_code == 200

    assert _record(client, book, "Who goes") == (book["ann"], "ai", False)


@pytest.mark.parametrize("basis", ["you", "ai"])
def test_a_plugin_write_that_changes_the_speaker_leaves_no_basis(client, book, basis):
    from studio_plugin_sdk.context import StudioPluginContext

    _put(client, book, "Who goes", character_id=book["ann"], basis=basis)
    line = _line(_view(client, book), "Who goes")

    StudioPluginContext.update_segment(None, line["id"], character_id=book["ben"])

    assert _record(client, book, "Who goes") == (book["ben"], "", False)


def test_a_plugin_write_that_repeats_the_speaker_keeps_the_basis(client, book):
    from studio_plugin_sdk.context import StudioPluginContext

    _put(client, book, "Who goes", character_id=book["ann"], basis="you")
    line = _line(_view(client, book), "Who goes")

    StudioPluginContext.update_segment(None, line["id"], character_id=book["ann"])

    assert _record(client, book, "Who goes") == (book["ann"], "you", False)


def test_an_empty_character_is_stored_as_none_and_claims_nothing(client, book):
    from app.db.core import get_connection

    _put(client, book, "Who goes", basis="pronoun", needs_review=True)
    line = _line(_view(client, book), "Who goes")

    body = {"segment_ids": [line["id"]], "updates": {"character_id": ""}}
    assert client.post("/api/segments/bulk-update", json=body).status_code == 200

    with get_connection() as conn:
        stored = conn.execute("SELECT character_id FROM chapter_segments WHERE id = ?", (line["id"],)).fetchone()[0]
    assert stored is None
    assert _record(client, book, "Who goes")[1] == ""
