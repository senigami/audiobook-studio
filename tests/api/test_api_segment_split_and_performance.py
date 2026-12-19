"""Routes for the chapter editor's stage directions, cues and Revise split."""
from __future__ import annotations

import uuid

import pytest

from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments

STAGE = {"kind": "stage_direction"}


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    return TestClient(fastapi_app)


def _chapter(texts: list[str]) -> tuple[str, list[str]]:
    pid = create_project("Split API Test")
    cid = create_chapter(pid, "Chapter 1", text_content=" ".join(texts))
    ids: list[str] = []
    run = uuid.uuid4().hex[:8]
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        for order, text in enumerate(texts):
            sid = f"seg_{run}_{order}"
            ids.append(sid)
            conn.execute(
                """
                INSERT INTO chapter_segments
                    (id, chapter_id, segment_order, text_content, character_id, speaker_profile_name, audio_status)
                VALUES (?, ?, ?, ?, 'char_a', 'Voice A', 'unprocessed')
                """,
                (sid, cid, order, text),
            )
        conn.commit()
    return cid, ids


def test_put_segment_accepts_and_validates_performance_data(client):
    cid, ids = _chapter(["She walks off."])
    ok = client.put(f"/api/segments/{ids[0]}", json={"performance_data": STAGE})
    assert ok.status_code == 200
    seg = client.get(f"/api/chapters/{cid}/segments").json()["segments"][0]
    assert seg["performance_data"] == STAGE

    bad = client.put(f"/api/segments/{ids[0]}", json={"performance_data": {"kind": "stage_direction", "x": 1}})
    assert bad.status_code == 400
    assert get_chapter_segments(cid)[0]["performance_data"] == STAGE


def test_bulk_update_rejects_invalid_performance_data(client):
    cid, ids = _chapter(["One.", "Two."])
    bad = client.post("/api/segments/bulk-update", json={"segment_ids": ids, "updates": {"performance_data": {"kind": "nope"}}})
    assert bad.status_code == 400
    ok = client.post("/api/segments/bulk-update", json={"segment_ids": ids, "updates": {"performance_data": STAGE}})
    assert ok.status_code == 200
    assert [s["performance_data"] for s in get_chapter_segments(cid)] == [STAGE, STAGE]


def test_script_view_assignments_round_trip_performance_data(client):
    cid, ids = _chapter(["Line one.", "Line two."])
    put = client.put(
        f"/api/chapters/{cid}/script-view/assignments",
        json={"assignments": [{"span_ids": [ids[1]], "character_id": None, "performance_data": STAGE}]},
    )
    assert put.status_code == 200
    spans = {s["id"]: s for s in put.json()["spans"]}
    assert spans[ids[1]]["performance_data"] == STAGE

    # Omitting the key keeps the annotation under a voice paint.
    again = client.put(
        f"/api/chapters/{cid}/script-view/assignments",
        json={"assignments": [{"span_ids": [ids[1]], "character_id": "char_b"}]},
    )
    assert {s["id"]: s for s in again.json()["spans"]}[ids[1]]["performance_data"] == STAGE

    bad = client.put(
        f"/api/chapters/{cid}/script-view/assignments",
        json={"assignments": [{"span_ids": [ids[0]], "performance_data": {"kind": "bogus"}}]},
    )
    assert bad.status_code == 400


def test_split_route_splits_at_offset_and_keeps_voice(client):
    cid, ids = _chapter(["First half. Second half.", "Tail."])
    resp = client.post(f"/api/segments/{ids[0]}/split", json={"offset": 12})
    assert resp.status_code == 200
    left, right = resp.json()["segments"]
    assert left["id"] == ids[0]
    assert (left["text_content"], right["text_content"]) == ("First half. ", "Second half.")
    assert right["character_id"] == "char_a" and right["speaker_profile_name"] == "Voice A"
    assert "segment_order" not in left
    listed = [s["id"] for s in client.get(f"/api/chapters/{cid}/segments").json()["segments"]]
    assert listed == [ids[0], right["id"], ids[1]]


@pytest.mark.parametrize("body", [{"offset": 0}, {"offset": 24}, {"offset": 500}, {"offset": -3}, {"offset": "5"}, {"offset": True}, {}])
def test_split_route_rejects_bad_offsets(client, body):
    cid, ids = _chapter(["First half. Second half."])
    resp = client.post(f"/api/segments/{ids[0]}/split", json=body)
    assert resp.status_code == 400
    assert len(get_chapter_segments(cid)) == 1


def test_split_route_unknown_segment_is_404(client):
    assert client.post("/api/segments/nope/split", json={"offset": 2}).status_code == 404
