import os

import pytest

from app.db import create_project, create_chapter, get_chapter_segments, update_segment, create_character, sync_chapter_segments
from app.db.core import init_db


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    return TestClient(fastapi_app)


@pytest.fixture
def clean_db(tmp_path):
    db_path = str(tmp_path / "test_api_chapters_script_view.db")
    if os.path.exists(db_path):
        os.unlink(db_path)
    os.environ["DB_PATH"] = db_path
    import app.db.core
    import importlib

    importlib.reload(app.db.core)
    init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()
    yield
    if os.path.exists(db_path):
        os.unlink(db_path)


def _assign_segment(segment_id: str, character_id: str, speaker_profile_name: str) -> None:
    update_segment(
        segment_id,
        character_id=character_id,
        speaker_profile_name=speaker_profile_name,
    )


def test_script_view_reconstructs_paragraphs(clean_db, client):
    pid = create_project("Script Project")
    # Paragraphs separated by \n\n
    text = "Para one sentence one. Para one sentence two.\n\nPara two sentence one."
    cid = create_chapter(pid, "Chapter 1", text)
    # sync_chapter_segments usually happens in create_chapter, but let's be explicit
    sync_chapter_segments(cid, text)

    response = client.get(f"/api/chapters/{cid}/script-view")
    assert response.status_code == 200
    data = response.json()

    assert data["chapter_id"] == cid
    assert data["base_revision_id"].startswith("rev_")
    assert len(data["paragraphs"]) == 2
    assert len(data["spans"]) == 3

    # Check span grouping in paragraphs
    p1 = data["paragraphs"][0]
    p2 = data["paragraphs"][1]
    assert p1["span_ids"] == [data["spans"][0]["id"], data["spans"][1]["id"]]
    assert p2["span_ids"] == [data["spans"][2]["id"]]

    # Check span content
    assert "Para one sentence one." in data["spans"][0]["text"]
    assert "Para two sentence one." in data["spans"][2]["text"]


def test_script_view_sanitized_fallback(clean_db, client):
    pid = create_project("P2")
    # Text with characters that should be cleaned (brackets)
    text = "Hello [world]."
    cid = create_chapter(pid, "C1", text)
    sync_chapter_segments(cid, text)

    response = client.get(f"/api/chapters/{cid}/script-view")
    assert response.status_code == 200
    data = response.json()

    span = data["spans"][0]
    assert span["text"] == "Hello [world]."
    # sanitized_text should have [ and ] removed by generic text sanitization.
    assert "world" in span["sanitized_text"]
    assert "[" not in span["sanitized_text"]
    assert "]" not in span["sanitized_text"]


def test_script_view_render_batches_grouping_and_limit(clean_db, client, monkeypatch):
    pid = create_project("P3")
    # Text that would exceed a small limit if grouped
    text = "Short one. Short two. Short three."
    cid = create_chapter(pid, "C1", text)
    sync_chapter_segments(cid, text)

    char_id = create_character(pid, "Narrator", "Profile")
    segments = get_chapter_segments(cid)
    for s in segments:
        _assign_segment(s["id"], char_id, "Profile")

    # Mock a very small limit to force batch splitting
    import app.engines.behavior
    monkeypatch.setattr(app.engines.behavior, "get_text_chunk_limit", lambda eid: 15)

    response = client.get(f"/api/chapters/{cid}/script-view")
    data = response.json()

    # "Short one. " is 11 chars. "Short two. " is 11 chars. Total 22 > 15.
    # Should split into multiple batches.
    assert len(data["render_batches"]) > 1

    # Check that compatible adjacent spans are grouped when under limit
    monkeypatch.setattr(app.engines.behavior, "get_text_chunk_limit", lambda eid: 1000)
    response = client.get(f"/api/chapters/{cid}/script-view")
    data = response.json()
    assert len(data["render_batches"]) == 1
    all_segments = get_chapter_segments(cid)
    assert data["render_batches"][0]["span_ids"] == [s["id"] for s in all_segments]


def test_script_view_base_revision_id_stability(clean_db, client):
    pid = create_project("P4")
    cid = create_chapter(pid, "C1", "Sentence one. Sentence two.")

    resp1 = client.get(f"/api/chapters/{cid}/script-view").json()
    rev1 = resp1["base_revision_id"]

    # Assignments change rev
    segments = get_chapter_segments(cid)
    char_id = create_character(pid, "A", "P")
    _assign_segment(segments[0]["id"], char_id, "P")

    resp2 = client.get(f"/api/chapters/{cid}/script-view").json()
    rev2 = resp2["base_revision_id"]
    assert rev1 != rev2


def test_reassignment_not_blocked_by_render_status_change(clean_db, client):
    """Reassigning a span must not 409 just because a render flipped audio_status.

    Regression: audio_status was part of the optimistic-concurrency token, so a
    render completing between two assignments rebuilt the base_revision_id and
    produced a false "modified by another process" conflict on reassignment.
    A render finishing is not a concurrent *assignment* edit and must not block one.
    """
    pid = create_project("P-reassign")
    cid = create_chapter(pid, "C1", "Sentence one. Sentence two.")
    char_a = create_character(pid, "Alice", "VoiceA")
    char_b = create_character(pid, "Bob", "VoiceB")

    view = client.get(f"/api/chapters/{cid}/script-view").json()
    span_id = view["spans"][0]["id"]

    # 1) Assign the span to Alice; capture the revision the client now holds.
    resp1 = client.put(
        f"/api/chapters/{cid}/script-view/assignments",
        json={
            "base_revision_id": view["base_revision_id"],
            "assignments": [
                {"span_ids": [span_id], "character_id": char_a, "speaker_profile_name": "VoiceA"}
            ],
        },
    )
    assert resp1.status_code == 200, resp1.text
    rev_after_assign = resp1.json()["base_revision_id"]

    # 2) A render completes for that span -> audio_status flips to 'done'.
    #    This is NOT an assignment edit and must not invalidate the held token.
    update_segment(span_id, audio_status="done")

    # 3) Reassign the span to Bob using the revision the client still holds.
    resp2 = client.put(
        f"/api/chapters/{cid}/script-view/assignments",
        json={
            "base_revision_id": rev_after_assign,
            "assignments": [
                {"span_ids": [span_id], "character_id": char_b, "speaker_profile_name": "VoiceB"}
            ],
        },
    )
    assert resp2.status_code == 200, resp2.text


def test_script_view_empty_chapter(clean_db, client):
    pid = create_project("P5")
    cid = create_chapter(pid, "Empty", "")

    response = client.get(f"/api/chapters/{cid}/script-view")
    assert response.status_code == 200
    data = response.json()
    assert data["paragraphs"] == []
    assert data["spans"] == []
    assert data["render_batches"] == []


def test_reading_a_script_never_asks_the_engine_server_to_plan(clean_db, client, caplog):
    """A line with no voice used to ask for a plan for engine "unknown" and log its refusal."""
    from unittest.mock import patch

    pid = create_project("No voice")
    text = "A line with no voice."
    cid = create_chapter(pid, "Chapter 1", text)
    sync_chapter_segments(cid, text)

    class Server:
        def plan_synthesis(self, *, engine_id, **_kwargs):
            raise RuntimeError(f"Engine not found: {engine_id}")

    with patch("app.engines.bridge_remote.RemoteBridgeHandler._get_tts_client", return_value=Server()):
        response = client.get(f"/api/chapters/{cid}/script-view")

    assert response.status_code == 200
    assert len(response.json()["render_batches"]) == 1
    assert "Engine not found" not in caplog.text
