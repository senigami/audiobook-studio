"""Book templates keep a book's chapter list, cast and settings, never its text or audio."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.api.web import app as fastapi_app
from app.core import config
from app.db.chapters import create_chapter, list_chapters
from app.db.characters import create_character, get_characters, update_character
from app.db.projects import create_project, get_project
from app.domain.projects.finishing import get_project_finishing, save_project_finishing


@pytest.fixture
def client():
    return TestClient(fastapi_app)


@pytest.fixture
def templates_dir(tmp_path, monkeypatch):
    folder = tmp_path / "templates"
    monkeypatch.setattr(config, "TEMPLATES_DIR", folder)
    return folder


@pytest.fixture
def book(clean_storage):
    project_id = create_project("Book One", "The Saga", "A. Writer", None, "Aria", series_position=1)
    create_chapter(project_id, "Prologue", "SECRET MANUSCRIPT TEXT", sort_order=0)
    create_chapter(project_id, "Chapter 1", "More secret text", sort_order=1)
    hero = create_character(project_id, "Hero", "Bram", color="#112233")
    update_character(hero, role="lead", voice_guidance="Warm")
    save_project_finishing(project_id, {**get_project_finishing(project_id), "silence_trim": "light"})
    return project_id


def _save(client, project_id, name="Saga setup"):
    response = client.post(f"/api/projects/{project_id}/template", json={"name": name})
    assert response.status_code == 200, response.text
    return response.json()["template"]


def test_saving_a_template_lists_it_with_its_counts(client, templates_dir, book):
    saved = _save(client, book)

    listed = client.get("/api/templates").json()

    assert listed["version"] == 1
    assert listed["templates"] == [saved]
    assert saved["name"] == "Saga setup"
    assert saved["series"] == "The Saga"
    assert (saved["chapter_count"], saved["cast_count"]) == (2, 1)


def test_the_stored_file_declares_its_version_and_holds_no_chapter_text(client, templates_dir, book):
    saved = _save(client, book)

    raw = (templates_dir / f"{saved['id']}.json").read_text(encoding="utf-8")

    assert json.loads(raw)["template_version"] == 1
    assert "SECRET" not in raw and "secret" not in raw
    assert json.loads(raw)["chapters"] == [{"title": "Prologue"}, {"title": "Chapter 1"}]


def test_a_book_started_from_a_template_gets_its_chapters_cast_and_settings(client, templates_dir, book):
    saved = _save(client, book)

    response = client.post(f"/api/templates/{saved['id']}/projects", json={"name": "Book Two", "series_position": 2})

    assert response.status_code == 200, response.text
    new_id = response.json()["project_id"]
    assert new_id != book
    project = get_project(new_id)
    assert (project["name"], project["series"], project["author"]) == ("Book Two", "The Saga", "A. Writer")
    assert project["series_position"] == 2
    assert project["speaker_profile_name"] == "Aria"
    chapters = list_chapters(new_id)
    assert [chapter["title"] for chapter in chapters] == ["Prologue", "Chapter 1"]
    assert all(not chapter.get("text_content") for chapter in chapters)
    assert all(chapter["audio_status"] == "unprocessed" for chapter in chapters)
    cast = get_characters(new_id)
    assert [(m["name"], m["speaker_profile_name"], m["color"], m["role"], m["voice_guidance"]) for m in cast] == [
        ("Hero", "Bram", "#112233", "lead", "Warm"),
    ]
    assert get_project_finishing(new_id)["silence_trim"] == "light"


def test_a_series_typed_for_the_new_book_wins_over_the_template(client, templates_dir, book):
    saved = _save(client, book)

    new_id = client.post(
        f"/api/templates/{saved['id']}/projects", json={"name": "Spin-off", "series": "Side Stories"},
    ).json()["project_id"]

    assert get_project(new_id)["series"] == "Side Stories"


def test_a_template_needs_a_name_and_a_real_book(client, templates_dir, book):
    assert client.post(f"/api/projects/{book}/template", json={"name": "   "}).status_code == 400
    assert client.post("/api/projects/no-such-book/template", json={"name": "X"}).status_code == 404
    assert client.get("/api/templates").json()["templates"] == []


@pytest.mark.parametrize("bad_id", ["..%5C..%5Csecret", "not-an-id", "A" * 32, "0" * 31])
def test_a_template_id_that_is_not_one_of_ours_is_refused(client, templates_dir, book, bad_id):
    assert client.post(f"/api/templates/{bad_id}/projects", json={"name": "X"}).status_code in (400, 404)
    assert client.delete(f"/api/templates/{bad_id}").status_code in (400, 404)


@pytest.mark.parametrize("bad_id", ["../secret", "..", "a/b", ""])
def test_a_traversal_id_never_reaches_the_disk(templates_dir, bad_id):
    from app.domain.projects import templates

    with pytest.raises(templates.TemplateError):
        templates.get_template(bad_id)
    with pytest.raises(templates.TemplateError):
        templates.delete_template(bad_id)


def test_a_file_from_another_version_is_not_listed_or_used(client, templates_dir, book):
    saved = _save(client, book)
    path = templates_dir / f"{saved['id']}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["template_version"] = 99
    path.write_text(json.dumps(data), encoding="utf-8")

    assert client.get("/api/templates").json()["templates"] == []
    assert client.post(f"/api/templates/{saved['id']}/projects", json={"name": "X"}).status_code == 404


def test_a_damaged_file_is_skipped_and_the_good_ones_still_list(client, templates_dir, book):
    good = _save(client, book, "Good")
    bad = _save(client, book, "Bad")
    path = templates_dir / f"{bad['id']}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["created_at"] = {"not": "a time"}
    path.write_text(json.dumps(data), encoding="utf-8")

    assert [t["id"] for t in client.get("/api/templates").json()["templates"]] == [good["id"]]
    assert client.post(f"/api/templates/{bad['id']}/projects", json={"name": "X"}).status_code == 404


def test_a_cast_value_that_is_not_text_is_left_out_of_the_new_book(client, templates_dir, book):
    saved = _save(client, book)
    path = templates_dir / f"{saved['id']}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["cast"][0]["role"] = {"not": "text"}
    path.write_text(json.dumps(data), encoding="utf-8")

    response = client.post(f"/api/templates/{saved['id']}/projects", json={"name": "Book Two"})

    assert response.status_code == 200, response.text
    [hero] = get_characters(response.json()["project_id"])
    assert hero["name"] == "Hero" and hero["role"] is None


def test_deleting_a_template_removes_it_and_leaves_the_book(client, templates_dir, book):
    saved = _save(client, book)

    assert client.delete(f"/api/templates/{saved['id']}").status_code == 200

    assert client.get("/api/templates").json()["templates"] == []
    assert client.delete(f"/api/templates/{saved['id']}").status_code == 404
    assert get_project(book)["name"] == "Book One"
