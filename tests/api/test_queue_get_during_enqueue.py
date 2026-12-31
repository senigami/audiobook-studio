"""#524: a queue GET that lands while a chapter is being queued must not
cancel it.

The route wrote the queue row first and the job only after the slow engine
checks; the GET treats an active row with no job as an orphan and cancels it.
The engine registry calls are the faked boundary: the check that asks the TTS
Server is where the GET is made to land.
"""
from __future__ import annotations

from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.api.web import app
from app.db.chapters import create_chapter, get_chapter
from app.db.projects import create_project
from app.db.queue import get_queue

client = TestClient(app)
ROUTE = "app.api.routers.generation_chapters"


def test_queue_get_inside_the_enqueue_window_leaves_the_chapter_queued():
    """R1: before the fix the GET cancelled the row and reset the chapter."""
    pid = create_project("Enqueue window")
    cid = create_chapter(pid, "C", text_content="A line.")
    seen_during_enqueue: list[dict] = []

    def engines_check_with_a_queue_get(_engine_ids):
        response = client.get("/api/processing_queue")
        seen_during_enqueue.extend(item for item in response.json() if item["chapter_id"] == cid)
        return None

    with patch(f"{ROUTE}._resolved_segment_profiles", return_value=["Narrator"]), \
         patch(f"{ROUTE}._validate_generation_engines", return_value=None), \
         patch(f"{ROUTE}.resolve_tts_engine_for_profiles", return_value=("xtts", False)), \
         patch(f"{ROUTE}._engines_for_profiles", return_value=["xtts"]), \
         patch(f"{ROUTE}._ensure_engines_enabled", side_effect=engines_check_with_a_queue_get), \
         patch(f"{ROUTE}._build_chapter_synthesis_task", return_value=MagicMock(script=[])), \
         patch(f"{ROUTE}.create_orchestrator", return_value=MagicMock()):
        response = client.post("/api/processing_queue", data={"project_id": pid, "chapter_id": cid})

    assert response.status_code == 200
    assert [item["status"] for item in seen_during_enqueue] == ["queued"]
    rows = [item for item in get_queue() if item["chapter_id"] == cid]
    assert [row["status"] for row in rows] == ["queued"]
    assert get_chapter(cid)["audio_status"] == "processing"


def test_forced_rerender_is_recorded_on_the_job_and_its_queue_row():
    """#515: the stop count needs to know a cancelled job was forced; the
    enqueue built the job without the flag."""
    from app.db.state import get_jobs

    pid = create_project("Forced flag")
    cid = create_chapter(pid, "C", text_content="A line.")
    with patch(f"{ROUTE}._resolved_segment_profiles", return_value=["Narrator"]), \
         patch(f"{ROUTE}._validate_generation_engines", return_value=None), \
         patch(f"{ROUTE}.resolve_tts_engine_for_profiles", return_value=("xtts", False)), \
         patch(f"{ROUTE}._engines_for_profiles", return_value=["xtts"]), \
         patch(f"{ROUTE}._ensure_engines_enabled", return_value=None), \
         patch(f"{ROUTE}._build_chapter_synthesis_task", return_value=MagicMock(script=[])), \
         patch(f"{ROUTE}.create_orchestrator", return_value=MagicMock()):
        response = client.post(
            "/api/processing_queue", data={"project_id": pid, "chapter_id": cid, "force_rerender": "true"},
        )

    queue_id = response.json()["queue_id"]
    assert get_jobs()[queue_id].force_rerender is True
    # The queue row records it too, so the stop count still knows once the
    # job state has pruned the job.
    assert next(row for row in get_queue() if row["id"] == queue_id)["force_rerender"] is True


def test_failed_enqueue_leaves_no_placeholder_job():
    """The placeholder job goes when the queue insert itself fails, or the
    chapter would read as generating forever."""
    from app.db.state import get_jobs

    pid = create_project("Insert fails")
    cid = create_chapter(pid, "C", text_content="A line.")
    before = set(get_jobs())
    with patch(f"{ROUTE}._resolved_segment_profiles", return_value=["Narrator"]), \
         patch(f"{ROUTE}._validate_generation_engines", return_value=None), \
         patch(f"{ROUTE}.db_add_to_queue", side_effect=RuntimeError("disk full")):
        response = client.post("/api/processing_queue", data={"project_id": pid, "chapter_id": cid})

    assert response.status_code == 400
    assert set(get_jobs()) == before
