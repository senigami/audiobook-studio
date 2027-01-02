"""Listening notes: kept per chapter with their line and time, and able to queue that line."""

from __future__ import annotations

import importlib
import json
import os
from unittest.mock import patch

import pytest


@pytest.fixture(autouse=True)
def voices(tmp_path, monkeypatch):
    from app.core import config

    voices_dir = tmp_path / "voices"
    default_dir = voices_dir / "Voice1" / "Default"
    default_dir.mkdir(parents=True)
    (voices_dir / "Voice1" / "voice.json").write_text(json.dumps({"id": "voice1-id", "default_variant": "Default"}))
    (default_dir / "profile.json").write_text(json.dumps({"engine": "xtts"}))
    monkeypatch.setattr(config, "VOICES_DIR", voices_dir)


@pytest.fixture
def clean_db(tmp_path):
    os.environ["DB_PATH"] = str(tmp_path / "test_chapter_notes.db")
    import app.db.core
    importlib.reload(app.db.core)
    app.db.core.init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()
    from app.db.state import update_settings
    update_settings({"default_speaker_profile": "Voice1", "default_engine": "xtts"})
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
    from app.db.segments import get_chapter_segments, sync_chapter_segments

    pid = create_project("Book")
    cid = create_chapter(pid, "One", "Hello world. Goodbye world.")
    sync_chapter_segments(cid, "Hello world. Goodbye world.")
    return {"project_id": pid, "id": cid, "lines": [seg["id"] for seg in get_chapter_segments(cid)]}


def _add(client, chapter, **body):
    return client.post(f"/api/chapters/{chapter['id']}/notes", json=body)


def test_a_note_is_kept_with_its_line_and_time(client, chapter):
    first = _add(client, chapter, segment_id=chapter["lines"][1], text="  Too flat here.  ", position_seconds=42.5)
    second = _add(client, chapter, segment_id=chapter["lines"][0], text="Mispronounced.", position_seconds=3)

    assert first.status_code == 200, first.text
    listed = client.get(f"/api/chapters/{chapter['id']}/notes").json()
    assert listed["version"] == 1
    assert [(n["segment_id"], n["text"], n["position_seconds"]) for n in listed["notes"]] == [
        (chapter["lines"][0], "Mispronounced.", 3.0),
        (chapter["lines"][1], "Too flat here.", 42.5),
    ]
    assert listed["notes"][1]["id"] == first.json()["note"]["id"] != second.json()["note"]["id"]
    assert all(n["rerender_job_id"] is None for n in listed["notes"])


def test_a_line_can_hold_several_notes_and_a_note_needs_no_time(client, chapter):
    line = chapter["lines"][0]
    assert _add(client, chapter, segment_id=line, text="One").status_code == 200
    assert _add(client, chapter, segment_id=line, text="Two", position_seconds=None).status_code == 200

    notes = client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"]
    assert [(n["text"], n["position_seconds"]) for n in notes] == [("One", None), ("Two", None)]


@pytest.mark.parametrize("body", [
    {"text": "No line"},
    {"segment_id": "not-a-line-of-this-chapter", "text": "Wrong line"},
    {"segment_id": "LINE", "text": "   "},
    {"segment_id": "LINE", "text": "x" * 2001},
    {"segment_id": "LINE", "text": "Bad time", "position_seconds": -1},
    {"segment_id": "LINE", "text": "Bad time", "position_seconds": "soon"},
    {"segment_id": "LINE", "text": "Bad time", "position_seconds": True},
])
def test_a_note_that_is_not_sound_is_refused_and_nothing_is_kept(client, chapter, body):
    if body.get("segment_id") == "LINE":
        body = {**body, "segment_id": chapter["lines"][0]}

    assert _add(client, chapter, **body).status_code == 400
    assert client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"] == []


def test_a_note_on_a_line_of_another_chapter_is_refused(client, chapter):
    from app.db.chapters import create_chapter
    from app.db.segments import get_chapter_segments, sync_chapter_segments

    other = create_chapter(chapter["project_id"], "Two", "Elsewhere.")
    sync_chapter_segments(other, "Elsewhere.")
    foreign = get_chapter_segments(other)[0]["id"]

    assert _add(client, chapter, segment_id=foreign, text="Not mine").status_code == 400


def test_notes_of_a_chapter_that_does_not_exist_are_not_found(client, chapter):
    assert client.get("/api/chapters/no-such-chapter/notes").status_code == 404
    assert client.post("/api/chapters/no-such-chapter/notes", json={"segment_id": "x", "text": "y"}).status_code == 404


def test_deleting_a_note_removes_only_that_note(client, chapter):
    keep = _add(client, chapter, segment_id=chapter["lines"][0], text="Keep").json()["note"]["id"]
    drop = _add(client, chapter, segment_id=chapter["lines"][0], text="Drop").json()["note"]["id"]

    assert client.delete(f"/api/chapters/{chapter['id']}/notes/{drop}").status_code == 200
    assert client.delete(f"/api/chapters/{chapter['id']}/notes/{drop}").status_code == 404
    assert [n["id"] for n in client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"]] == [keep]


def test_a_note_queues_its_own_line_through_the_line_render_route(client, chapter):
    from app.db.queue import get_queue
    from app.orchestration.tasks.synthesis import SynthesisTask

    line = chapter["lines"][1]
    note_id = _add(client, chapter, segment_id=line, text="Again, slower.", position_seconds=9).json()["note"]["id"]

    with patch("app.api.routers.generation_segments.put_job"), \
            patch("app.orchestration.scheduler.orchestrator.TaskOrchestrator.submit") as submit:
        response = client.post(f"/api/chapters/{chapter['id']}/notes/{note_id}/rerender")

    assert response.status_code == 200, response.text
    job_id = response.json()["job_id"]
    tasks = [call.args[0] for call in submit.call_args_list]
    assert len(tasks) == 1 and isinstance(tasks[0], SynthesisTask)
    assert tasks[0].task_id == job_id and tasks[0].segment_ids == [line]
    row = next(item for item in get_queue() if item["id"] == job_id)
    assert row["chapter_id"] == chapter["id"] and row["segment_ids"] == [line]
    note = client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"][0]
    assert note["rerender_job_id"] == job_id == response.json()["note"]["rerender_job_id"]
    assert note["rerender_requested_at"] > 0


def test_a_note_whose_line_is_gone_queues_nothing(client, chapter):
    from app.db.core import get_connection

    line = chapter["lines"][1]
    note_id = _add(client, chapter, segment_id=line, text="Again.").json()["note"]["id"]
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE id = ?", (line,))
        conn.commit()

    with patch("app.orchestration.scheduler.orchestrator.TaskOrchestrator.submit") as submit:
        response = client.post(f"/api/chapters/{chapter['id']}/notes/{note_id}/rerender")

    assert response.status_code == 409
    assert submit.call_count == 0
    assert client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"][0]["rerender_job_id"] is None


def test_a_render_the_line_route_refuses_leaves_the_note_unmarked(client, chapter):
    from app.db.state import update_settings

    note_id = _add(client, chapter, segment_id=chapter["lines"][0], text="Again.").json()["note"]["id"]
    update_settings({"default_speaker_profile": ""})

    with patch("app.orchestration.scheduler.orchestrator.TaskOrchestrator.submit") as submit:
        response = client.post(f"/api/chapters/{chapter['id']}/notes/{note_id}/rerender")

    assert response.status_code == 400
    assert submit.call_count == 0
    assert client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"][0]["rerender_job_id"] is None


def test_deleting_a_chapter_or_its_book_takes_the_notes_with_it(client, chapter):
    from app.db.chapters import create_chapter, delete_chapter
    from app.db.core import get_connection
    from app.db.projects import delete_project
    from app.db.segments import get_chapter_segments, sync_chapter_segments

    other = create_chapter(chapter["project_id"], "Two", "Elsewhere.")
    sync_chapter_segments(other, "Elsewhere.")
    _add(client, chapter, segment_id=chapter["lines"][0], text="First chapter")
    client.post(f"/api/chapters/{other}/notes", json={"segment_id": get_chapter_segments(other)[0]["id"], "text": "Second"})

    def kept():
        with get_connection() as conn:
            return [row[0] for row in conn.execute("SELECT text FROM chapter_notes ORDER BY text")]

    delete_chapter(chapter["id"])
    assert kept() == ["Second"]
    delete_project(chapter["project_id"])
    assert kept() == []


@pytest.mark.parametrize("how", ["compact", "paint"])
def test_a_note_follows_its_words_when_lines_are_joined(client, chapter, how):
    line = chapter["lines"][0]
    assert client.post(f"/api/segments/{line}/split", json={"offset": 6}).status_code == 200
    from app.db.segments import get_chapter_segments

    left, right = [seg["id"] for seg in get_chapter_segments(chapter["id"])][:2]
    _add(client, chapter, segment_id=right, text="Too flat here.")

    if how == "compact":
        response = client.post(f"/api/chapters/{chapter['id']}/script-view/compact", json={})
    else:
        response = client.put(f"/api/chapters/{chapter['id']}/script-view/assignments", json={
            "assignments": [{"span_ids": [left, right], "speaker_profile_name": "Voice1"}],
        })

    assert response.status_code == 200, response.text
    texts = {seg["id"]: seg["text_content"] for seg in get_chapter_segments(chapter["id"])}
    assert right not in texts
    note = client.get(f"/api/chapters/{chapter['id']}/notes").json()["notes"][0]
    assert note["segment_id"] == left
    assert "world." in texts[left]
