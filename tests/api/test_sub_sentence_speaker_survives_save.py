"""A speaker painted on part of a sentence outlives a text save made elsewhere."""
import pytest

from app.db.characters import create_character
from app.db.core import get_connection
from app.db.projects import create_project

TEXT = 'The gate stood open. "You came back," said Mara, and she smiled. The hinge sang.'
QUOTE = '"You came back,"'


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    return TestClient(fastapi_app)


def _spans(client, cid):
    view = client.get(f"/api/chapters/{cid}/script-view").json()
    return view["base_revision_id"], view["spans"]


def test_a_speaker_on_part_of_a_sentence_and_its_audio_survive_a_save_elsewhere(client):
    pid = create_project("Sub-sentence speaker")
    mara = create_character(pid, "Mara", speaker_profile_name="Mara Voice")
    cid = client.post(
        f"/api/projects/{pid}/chapters", data={"title": "One", "text_content": TEXT}
    ).json()["chapter"]["id"]

    revision, spans = _spans(client, cid)
    line = next(span for span in spans if QUOTE in span["text"])
    start = line["text"].index(QUOTE)
    painted = client.put(f"/api/chapters/{cid}/script-view/assignments", json={
        "base_revision_id": revision, "assignments": [],
        "range_assignments": [{
            "start_span_id": line["id"], "start_offset": start,
            "end_span_id": line["id"], "end_offset": start + len(QUOTE),
            "character_id": mara, "speaker_profile_name": "Mara Voice",
        }],
    })
    assert painted.status_code == 200, painted.text
    quote = next(span for span in painted.json()["spans"] if span["character_id"] == mara)
    assert quote["text"].strip() == QUOTE
    with get_connection() as conn:
        conn.execute(
            "UPDATE chapter_segments SET audio_status = 'done', audio_file_path = 'quote.wav' WHERE id = ?",
            (quote["id"],),
        )
        conn.commit()

    chapter = client.get(f"/api/chapters/{cid}").json()
    saved = client.put(f"/api/chapters/{cid}", data={
        "text_content": chapter["text_content"].replace("The hinge sang.", "The old hinge sang twice."),
        "base_revision": chapter["text_revision"],
    })
    assert saved.status_code == 200, saved.text
    assert saved.json()["lost_assignments_count"] == 0

    _, after = _spans(client, cid)
    kept = next(span for span in after if span["text"].strip() == QUOTE)
    assert kept["id"] == quote["id"]
    assert kept["character_id"] == mara
    assert kept["speaker_profile_name"] == "Mara Voice"
    assert kept["audio_file_path"] == "quote.wav"
    assert kept["status"] == "rendered"
    assert any("old hinge" in span["text"] for span in after)
