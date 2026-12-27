"""#527 and #528: a chapter whose lines change after its audio was rendered
keeps that audio, shows it stale, and is never assembled as current by
accident.
"""
from __future__ import annotations

import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core.config import get_chapter_dir
from app.db import update_segments_bulk
from app.db.chapters import create_chapter, get_chapter, update_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.queue import add_to_queue
from app.db.segments import get_chapter_segments, sync_chapter_segments, write_back_segment_audio_guarded
from app.domain.chapters.operations import save_script_assignments

client = TestClient(app)
RENDERED_AT = 1000.0


def _rendered_chapter(title="Chapter One", text="First line. Second line."):
    """A finished chapter: done lines with files, a chapter.wav, a render time."""
    pid = create_project(f"Stale {title}")
    cid = create_chapter(pid, title, text_content=text)
    sync_chapter_segments(cid, text)
    chapter_dir = get_chapter_dir(pid, cid)
    (chapter_dir / "segments").mkdir(parents=True, exist_ok=True)
    (chapter_dir / "chapter.wav").write_bytes(b"old chapter audio")
    for row in get_chapter_segments(cid):
        (chapter_dir / "segments" / f"{row['id']}.wav").write_bytes(b"RIFF")
        update_segments_bulk([row["id"]], audio_status="done", audio_file_path=f"{row['id']}.wav")
    with get_connection() as conn:
        conn.execute(
            "UPDATE chapters SET audio_status = 'done', audio_file_path = 'chapter.wav', "
            "audio_generated_at = ?, text_last_modified = ? WHERE id = ?",
            (RENDERED_AT, RENDERED_AT - 1, cid),
        )
        conn.commit()
    return pid, cid, chapter_dir


def _is_stale(chapter) -> bool:
    return bool(chapter["text_last_modified"] and chapter["audio_generated_at"]
                and chapter["text_last_modified"] > chapter["audio_generated_at"])


def test_voice_change_keeps_the_chapter_audio_and_marks_it_stale():
    """#527, R1: one repainted line deleted chapter.wav at once."""
    _pid, cid, chapter_dir = _rendered_chapter()
    line = get_chapter_segments(cid)[0]["id"]

    save_script_assignments(cid, assignments=[{"speaker_profile_name": "Another Voice", "span_ids": [line]}])

    assert (chapter_dir / "chapter.wav").exists()
    chapter = get_chapter(cid)
    assert chapter["audio_file_path"] == "chapter.wav"
    assert chapter["audio_generated_at"] == RENDERED_AT
    assert _is_stale(chapter)


def test_chapter_list_does_not_flip_an_edited_chapter_back_to_done():
    """#528, R1: the list's reconcile saw the old file and set the edited
    chapter done again."""
    pid, cid, _dir = _rendered_chapter()
    update_chapter(cid, text_content="First line, edited. Second line.")
    assert get_chapter(cid)["audio_status"] == "unprocessed"

    assert client.get(f"/api/projects/{pid}/chapters").status_code == 200

    assert get_chapter(cid)["audio_status"] == "unprocessed"


def test_assemble_refuses_a_stale_chapter_and_names_it():
    """#528, R1: assemble only checked status and path."""
    pid, cid, _dir = _rendered_chapter(title="The Edited One")
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_last_modified = ? WHERE id = ?", (RENDERED_AT + 5, cid))
        conn.commit()

    with patch("app.api.routers.projects_assembly.create_orchestrator") as orchestrator:
        response = client.post(f"/api/projects/{pid}/assemble")

    assert response.status_code == 409
    assert response.json()["stale_chapters"] == ["The Edited One"]
    assert response.json()["stale_chapter_ids"] == [cid]
    assert "The Edited One" in response.json()["error"]
    orchestrator.return_value.submit.assert_not_called()


def test_assemble_takes_a_stale_chapter_when_asked():
    """#528: the explicit override assembles the old audio."""
    pid, cid, _dir = _rendered_chapter()
    update_chapter(cid, text_content="First line, edited. Second line.")

    with patch("app.api.routers.projects_assembly.create_orchestrator") as orchestrator:
        response = client.post(f"/api/projects/{pid}/assemble", data={"allow_stale": "true"})

    assert response.status_code == 200
    orchestrator.return_value.submit.assert_called_once()


def test_assemble_takes_only_the_stale_chapters_that_were_accepted():
    """#575: a chapter that changed after the list was opened is still refused."""
    pid, cid, _dir = _rendered_chapter(title="Accepted")
    update_chapter(cid, text_content="First line, edited. Second line.")

    def assemble(ids):
        with patch("app.api.routers.projects_assembly.create_orchestrator") as orchestrator:
            response = client.post(f"/api/projects/{pid}/assemble", data={"allow_stale_ids": json.dumps(ids)})
        return response, orchestrator.return_value.submit.call_count

    response, submitted = assemble(["some-other-chapter"])
    assert (response.status_code, submitted) == (409, 0)
    assert response.json()["stale_chapter_ids"] == [cid]

    response, submitted = assemble([cid])
    assert (response.status_code, submitted) == (200, 1)


@pytest.mark.parametrize("value", ["not json", '"c1"', "[1]", "{}"])
def test_assemble_rejects_a_malformed_accepted_list(value):
    pid, _cid, _dir = _rendered_chapter()
    response = client.post(f"/api/projects/{pid}/assemble", data={"allow_stale_ids": value})
    assert response.status_code == 400


@pytest.mark.parametrize("picked", [[], ["deleted"], ["KEPT", "deleted"]])
def test_assemble_never_changes_what_was_picked(picked):
    """An empty pick is not the whole book, and a deleted chapter is not dropped quietly."""
    pid, cid, _dir = _rendered_chapter(title="Picked")
    ids = [cid if i == "KEPT" else i for i in picked]
    with patch("app.api.routers.projects_assembly.create_orchestrator") as orchestrator:
        response = client.post(f"/api/projects/{pid}/assemble", data={"chapter_ids": json.dumps(ids)})
    assert response.status_code == 400
    orchestrator.return_value.submit.assert_not_called()


def test_rendering_one_line_does_not_clear_the_chapter_stale_state():
    """#528, R1: a line write moved chapters.audio_generated_at, so the
    chapter looked current again though chapter.wav was never re-stitched."""
    _pid, cid, _dir = _rendered_chapter()
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_last_modified = ? WHERE id = ?", (RENDERED_AT + 5, cid))
        conn.commit()
    row = get_chapter_segments(cid)[0]
    fingerprints = {row["id"]: {
        "text_hash": row["text_hash"], "character_id": None, "speaker_profile_name": None,
        "performance_data": row.get("performance_data"),
    }}

    write_back_segment_audio_guarded(fingerprints, f"/x/{row['id']}.wav", cid)
    update_segments_bulk([row["id"]], audio_status="done", audio_file_path=f"{row['id']}.wav")

    assert get_chapter(cid)["audio_generated_at"] == RENDERED_AT
    assert _is_stale(get_chapter(cid))


def test_queueing_keeps_the_render_time_of_the_audio_on_disk():
    """#528, R1: enqueue cleared audio_generated_at, so after a render that
    failed or was cancelled the old file came back as current."""
    pid, cid, _dir = _rendered_chapter()
    with get_connection() as conn:
        conn.execute("UPDATE chapters SET text_last_modified = ? WHERE id = ?", (RENDERED_AT + 5, cid))
        conn.commit()

    assert add_to_queue(pid, cid)

    assert get_chapter(cid)["audio_generated_at"] == RENDERED_AT
