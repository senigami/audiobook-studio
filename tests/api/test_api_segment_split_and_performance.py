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


def _synced_chapter(text: str) -> tuple[str, list[dict]]:
    from app.db.segments import sync_chapter_segments

    cid = create_chapter(create_project("Edit Split Test"), "Chapter 1", text_content=text)
    sync_chapter_segments(cid, text)
    return cid, get_chapter_segments(cid)


def _chapter_text(cid: str) -> str:
    with get_connection() as conn:
        return conn.execute("SELECT text_content FROM chapters WHERE id = ?", (cid,)).fetchone()["text_content"]


def _assert_chain(cid: str) -> list[dict]:
    segs = sorted(get_chapter_segments(cid), key=lambda s: s["start_offset"])
    assert segs[0]["start_offset"] == 0
    for a, b in zip(segs, segs[1:]):
        assert a["end_offset"] == b["start_offset"]
    assert segs[-1]["end_offset"] == len(_chapter_text(cid))
    return segs


@pytest.mark.parametrize("new_text", ["First line, now much longer than before. ", "Hi. "])
def test_segment_text_edit_keeps_offsets_chained_and_split_works(client, new_text):
    from app.db.segments import segment_text_hash

    cid, segs = _synced_chapter("First line. Second line. Third line.")
    assert len(segs) >= 2
    first = segs[0]
    rest = "".join(s["text_content"] for s in segs[1:])

    resp = client.put(f"/api/segments/{first['id']}", json={"text_content": new_text})
    assert resp.status_code == 200

    chain = _assert_chain(cid)
    edited = chain[0]
    assert edited["id"] == first["id"]
    assert edited["text_content"] == new_text
    assert edited["end_offset"] == len(new_text)
    assert edited["text_hash"] == segment_text_hash(new_text)
    assert _chapter_text(cid) == new_text + rest

    split = client.post(f"/api/segments/{first['id']}/split", json={"offset": 3})
    assert split.status_code == 200
    left, right = split.json()["segments"]
    assert left["text_content"] + right["text_content"] == new_text
    _assert_chain(cid)


def test_split_route_maps_contiguity_violation_to_409(client):
    cid, segs = _synced_chapter("First line. Second line.")
    with get_connection() as conn:
        # Words the lines don't hold: a shifted offset alone is now repaired.
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", ("Frist line. Second line.", cid))
        conn.commit()
    resp = client.post(f"/api/segments/{segs[0]['id']}/split", json={"offset": 3})
    assert resp.status_code == 409


def test_text_edit_on_out_of_step_chapter_is_409_and_changes_nothing(client):
    cid, segs = _synced_chapter("First line. Second line.")
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", ("Frist line. Second line.", cid))
        conn.commit()
    before_text = _chapter_text(cid)
    resp = client.put(f"/api/segments/{segs[0]['id']}", json={"text_content": "Changed. "})
    assert resp.status_code == 409
    assert _chapter_text(cid) == before_text
    assert get_chapter_segments(cid)[0]["text_content"] == segs[0]["text_content"]


def test_text_edit_while_chapter_lock_is_held_is_409(client):
    import time

    cid, segs = _synced_chapter("First line. Second line.")
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO chapter_locks (chapter_id, held_by, acquired_at) VALUES (?, ?, ?)",
            (cid, "test", time.time()),
        )
        conn.commit()
    resp = client.put(f"/api/segments/{segs[0]['id']}", json={"text_content": "Changed. "})
    assert resp.status_code == 409
    assert get_chapter_segments(cid)[0]["text_content"] == segs[0]["text_content"]


def test_bulk_update_rejects_text_content(client):
    cid, segs = _synced_chapter("First line. Second line.")
    resp = client.post(
        "/api/segments/bulk-update",
        json={"segment_ids": [segs[0]["id"]], "updates": {"text_content": "Changed. "}},
    )
    assert resp.status_code == 400
    assert get_chapter_segments(cid)[0]["text_content"] == segs[0]["text_content"]


def test_text_edit_growing_by_exactly_the_next_line_length_saves(client):
    cid, segs = _synced_chapter("First line. Second line. Third line.")
    first, second = segs[0], segs[1]
    new_text = first["text_content"] + "x" * len(second["text_content"])
    resp = client.put(f"/api/segments/{first['id']}", json={"text_content": new_text})
    assert resp.status_code == 200
    chain = _assert_chain(cid)
    assert chain[0]["text_content"] == new_text


def test_text_edit_to_empty_is_400(client):
    cid, segs = _synced_chapter("First line. Second line.")
    resp = client.put(f"/api/segments/{segs[0]['id']}", json={"text_content": ""})
    assert resp.status_code == 400
    assert get_chapter_segments(cid)[0]["text_content"] == segs[0]["text_content"]


def _counted_chapter(text: str) -> tuple[str, list[dict]]:
    from app.db.segments import sync_chapter_segments
    from app.utils.text.textops import compute_chapter_metrics

    cid = create_chapter(create_project("Counts Test"), "Chapter 1", text_content=text, **compute_chapter_metrics(text))
    sync_chapter_segments(cid, text)
    return cid, get_chapter_segments(cid)


def _counts(cid: str) -> tuple[int, int, float]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT char_count, word_count, predicted_audio_length FROM chapters WHERE id = ?", (cid,)
        ).fetchone()
    return row["char_count"], row["word_count"], row["predicted_audio_length"]


def test_text_edit_updates_chapter_word_and_character_counts(client):
    cid, segs = _counted_chapter("First line. Second line. Third line.")
    assert _counts(cid)[:2] == (36, 6)

    resp = client.put(f"/api/segments/{segs[0]['id']}", json={"text_content": "The very first line, now longer. "})
    assert resp.status_code == 200

    text = _chapter_text(cid)
    assert text == "The very first line, now longer. Second line. Third line."
    # Whole seconds at the baseline 16.7 chars per second: 36 chars was 2.0.
    assert _counts(cid) == (57, 10, 3.0)


def test_split_keeps_chapter_counts_in_step(client):
    cid, segs = _counted_chapter("First line. Second line. Third line.")
    before = _counts(cid)
    assert client.post(f"/api/segments/{segs[0]['id']}/split", json={"offset": 6}).status_code == 200
    assert _chapter_text(cid) == "First line. Second line. Third line."
    assert _counts(cid) == before


def test_split_offset_counts_code_points_for_emoji_lines(client):
    # The browser converts its UTF-16 index to this code-point offset.
    text = "\U0001F389\U0001F680 Party time. Then quiet."
    cid, ids = _chapter([text])
    resp = client.post(f"/api/segments/{ids[0]}/split", json={"offset": 15})
    assert resp.status_code == 200
    left, right = resp.json()["segments"]
    assert (left["text_content"], right["text_content"]) == ("\U0001F389\U0001F680 Party time. ", "Then quiet.")


def test_chapter_counts_ignore_windows_line_endings(client):
    # Stored text is LF only, so the counts must not include the \r.
    pid = create_project("CRLF Counts")
    resp = client.post(
        f"/api/projects/{pid}/chapters",
        data={"title": "Chapter 1", "text_content": "Hello there.\r\nGeneral Kenobi."},
    )
    chapter = resp.json()["chapter"]
    assert (chapter["char_count"], chapter["word_count"]) == (28, 4)

    resp = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "One.\r\nTwo.\r\nThree.", "base_revision": chapter["text_revision"]},
    )
    assert resp.status_code == 200
    assert _counts(chapter["id"])[:2] == (16, 3)


@pytest.mark.parametrize("route", ["edit", "split", "paint", "compact"])
def test_every_positional_route_answers_409_with_what_to_do(client, route):
    cid, segs = _synced_chapter("First line. Second line.")
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_content = ? WHERE id = ?", ("Frist line. Second line.", cid))
        conn.commit()
    sid = segs[0]["id"]
    if route == "edit":
        resp = client.put(f"/api/segments/{sid}", json={"text_content": "Changed. "})
    elif route == "split":
        resp = client.post(f"/api/segments/{sid}/split", json={"offset": 3})
    elif route == "paint":
        resp = client.put(f"/api/chapters/{cid}/script-view/assignments", json={"assignments": [], "range_assignments": [
            {"start_span_id": sid, "start_offset": 0, "end_span_id": sid, "end_offset": 5,
             "speaker_profile_name": "Bee", "character_id": None}]})
    else:
        resp = client.post(f"/api/chapters/{cid}/script-view/compact", json={})
    assert resp.status_code == 409
    body = resp.json()
    assert "Open Write, check the text and save it" in (body.get("detail") or body.get("message"))
