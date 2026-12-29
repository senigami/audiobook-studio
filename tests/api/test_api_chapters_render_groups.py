"""Tests for GET /projects/{project_id}/chapters/{chapter_id}/render_groups."""
import os
import pytest
from unittest.mock import patch
from app.db.core import init_db


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture
def clean_db(tmp_path):
    db_path = str(tmp_path / "test_api_render_groups.db")
    if os.path.exists(db_path):
        os.unlink(db_path)
    os.environ["DB_PATH"] = db_path
    import app.db.core
    import importlib
    importlib.reload(app.db.core)
    init_db()

    from app.db.state import update_settings
    update_settings({"default_speaker_profile": "DefaultVoice"})

    yield
    if os.path.exists(db_path):
        os.unlink(db_path)


def _make_project_and_chapter(client, title="TestProj", chapter_title="Ch1", text="Hello. World."):
    from app.db.projects import create_project
    pid = create_project(title)
    resp = client.post(f"/api/projects/{pid}/chapters", data={"title": chapter_title, "text_content": text})
    assert resp.status_code == 200
    cid = resp.json()["chapter"]["id"]
    return pid, cid


def test_render_groups_partitions_all_segments(clean_db, client):
    """All segment ids must appear exactly once across all groups."""
    # Use a small text_chunk_limit to force multiple groups from consecutive segments.
    # Monkeypatch get_text_chunk_limit to a small number so short segments still split.
    pid, cid = _make_project_and_chapter(
        client,
        text="Alpha sentence here. Beta sentence here. Gamma sentence here."
    )

    # Sync to ensure we have ≥3 segments.
    from app.db.segments import sync_chapter_segments
    sync_chapter_segments(cid, "Alpha sentence here. Beta sentence here. Gamma sentence here.")

    segs_resp = client.get(f"/api/chapters/{cid}/segments")
    assert segs_resp.status_code == 200
    all_seg_ids = [s["id"] for s in segs_resp.json()["segments"] if s.get("text_content", "").strip()]

    # Patch limit to a tiny number to force multiple groups (each segment its own group).
    with patch("app.domain.chunk_groups.get_text_chunk_limit", return_value=5):
        resp = client.get(f"/api/projects/{pid}/chapters/{cid}/render_groups")

    assert resp.status_code == 200
    data = resp.json()

    assert "count" in data
    assert "groups" in data
    assert data["count"] == len(data["groups"])

    # All segment ids from non-empty segments must be accounted for, each exactly once.
    returned_ids = []
    for group in data["groups"]:
        returned_ids.extend(group["segment_ids"])

    assert set(returned_ids) == set(all_seg_ids), (
        f"Returned ids {set(returned_ids)} != expected {set(all_seg_ids)}"
    )
    assert len(returned_ids) == len(all_seg_ids), "Duplicate or missing segment ids"

    # Each group must have required keys.
    for i, group in enumerate(data["groups"]):
        assert group["index"] == i
        assert "engine" in group
        assert "char_count" in group
        assert isinstance(group["segment_ids"], list)
        assert len(group["segment_ids"]) > 0


def test_render_groups_never_packs_rows_regardless_of_chunk_limit(clean_db, client):
    """#232 Task 005b (RISK-3): a chapter_segments row IS the render unit by
    construction now -- render_groups no longer recomputes packing live, so
    even a huge chunk limit must NOT merge separate rows into fewer groups.
    (Pre-005b this endpoint called build_chunk_groups at read time and DID
    pack short segments together; that packing decision now happens once, at
    row-creation time inside sync_chapter_segments, never here.)"""
    pid, cid = _make_project_and_chapter(
        client,
        text="Hi. Bye."
    )
    from app.db.segments import sync_chapter_segments
    sync_chapter_segments(cid, "Hi. Bye.")
    segs_resp = client.get(f"/api/chapters/{cid}/segments")
    all_seg_ids = [s["id"] for s in segs_resp.json()["segments"] if s.get("text_content", "").strip()]

    with patch("app.domain.chunk_groups.get_text_chunk_limit", return_value=100_000):
        resp = client.get(f"/api/projects/{pid}/chapters/{cid}/render_groups")

    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] == len(all_seg_ids)
    # All segments still accounted for.
    returned_ids = [sid for g in data["groups"] for sid in g["segment_ids"]]
    assert set(returned_ids) == set(all_seg_ids)


def test_render_groups_use_the_book_voice_like_the_render_does(clean_db, client):
    from app.db.projects import update_project
    pid, cid = _make_project_and_chapter(client)
    update_project(pid, speaker_profile_name="BookVoice")

    engines = {"BookVoice": "book-engine", "DefaultVoice": "default-engine"}
    with patch("app.domain.chunk_groups.resolve_profile_engine", side_effect=lambda name, *_: engines.get(name, "")):
        resp = client.get(f"/api/projects/{pid}/chapters/{cid}/render_groups")

    assert {group["engine"] for group in resp.json()["groups"]} == {"book-engine"}
