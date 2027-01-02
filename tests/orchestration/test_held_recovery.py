"""Interrupted jobs held at boot for a resume-or-discard answer.

The orchestrator owns the held jobs. Resume goes through ``recover()``;
discard only settles queue rows. Progress shown for a held job comes from the
chapter's line records, never from files on disk.
"""
import time
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core.boot import run_schema_migrations, run_startup_recovery
from app.core.config import get_chapter_dir
from app.db import get_connection
from app.db.chapters import create_chapter
from app.db.models import Job
from app.db.projects import create_project
from app.db.queue import get_queue, upsert_queue_row
from app.db.state import get_settings, put_job, update_settings
from app.orchestration.tasks.base import TaskContext

client = TestClient(app)


def _render(task_id="held-1", chapter_id=None, project_id=None, **payload) -> TaskContext:
    return TaskContext(
        task_id=task_id, task_type="synthesis", source="ui", project_id=project_id, chapter_id=chapter_id,
        payload={"_recovered_from_status": "running", "engine_id": "xtts", "script_text": "t",
                 "output_path": "/nonexistent/out.wav", **payload},
    )


def _assembly(task_id="asm-1") -> TaskContext:
    return TaskContext(task_id=task_id, task_type="assembly", project_id="p1", payload={"_recovered_from_status": "running"})


def _published(progress_service) -> list:
    return [(c.kwargs["status"], c.kwargs.get("reason_code")) for c in progress_service.publish.call_args_list]


def _row_status(job_id):
    return next(row["status"] for row in get_queue() if row["id"] == job_id)


@pytest.fixture
def ask_first():
    before = bool(get_settings().get("ask_before_resuming_jobs"))
    update_settings({"ask_before_resuming_jobs": True})
    yield
    update_settings({"ask_before_resuming_jobs": before})


def test_the_setting_is_off_unless_turned_on():
    assert get_settings()["ask_before_resuming_jobs"] is False


def test_held_jobs_are_not_started_and_nothing_is_published(orchestrator, progress_service):
    held = orchestrator.hold_recovery([_render(custom_title="Chapter 4")])

    assert held == ["held-1"]
    assert progress_service.publish.call_count == 0
    assert orchestrator.held_recovery() == [{
        "id": "held-1", "kind": "synthesis", "title": "Chapter 4", "project_id": None, "chapter_id": None,
        "interrupted_status": "running", "percent_complete": None,
    }]


def test_an_interrupted_assembly_is_ended_at_once_and_never_held(orchestrator, progress_service):
    held = orchestrator.hold_recovery([_assembly(), _render()])

    assert held == ["held-1"]
    assert ("failed", "assembly_interrupted") in _published(progress_service)
    assert [job["id"] for job in orchestrator.held_recovery()] == ["held-1"]


def test_resume_goes_through_recovery_and_reuses_valid_artifacts(orchestrator, progress_service):
    progress_service.reconcile.return_value = {"artifact_state": "valid", "can_reuse": True}
    orchestrator.hold_recovery([_render()])

    resumed = orchestrator.resume_held_recovery()

    assert resumed == ["held-1"]
    assert ("done", "recovery_reused") in _published(progress_service)
    assert orchestrator.held_recovery() == []
    assert orchestrator.resume_held_recovery() == []


def test_discard_cancels_the_rows_and_starts_nothing(clean_db, orchestrator, progress_service):
    upsert_queue_row("held-1", status="running", custom_title="Chapter 4", engine="xtts")
    orchestrator.hold_recovery([_render()])

    discarded = orchestrator.discard_held_recovery()

    assert discarded == ["held-1"]
    assert _row_status("held-1") == "cancelled"
    assert progress_service.publish.call_count == 0
    assert orchestrator.held_recovery() == []
    assert orchestrator.resume_held_recovery() == []


def test_resume_drops_a_job_whose_chapter_was_queued_again(clean_db, orchestrator, progress_service):
    pid = create_project("Book")
    cid = create_chapter(pid, "One")
    put_job(Job(id="newer", project_id=pid, chapter_id=cid, engine="xtts", chapter_file="c", status="queued", created_at=time.time()))
    orchestrator.hold_recovery([_render(chapter_id=cid, project_id=pid)])

    assert orchestrator.resume_held_recovery() == []
    assert progress_service.publish.call_count == 0


def _line(conn, seg_id, chapter_id, order, start, end, text, status):
    conn.execute(
        """
        INSERT INTO chapter_segments
            (id, chapter_id, segment_order, text_content, text_hash, start_offset, end_offset,
             character_id, speaker_profile_name, audio_status, audio_file_path, audio_generated_at)
        VALUES (?, ?, ?, ?, 'deadbeef', ?, ?, NULL, 'narrator', ?, NULL, NULL)
        """,
        (seg_id, chapter_id, order, text, start, end, status),
    )
    conn.commit()


def test_progress_shown_comes_from_line_records_not_from_files_on_disk(clean_db, orchestrator):
    run_schema_migrations()
    pid = create_project("Book")
    cid = create_chapter(pid, "The Long Road", "aaaaaaaaaabbbbbbbbbb")
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        _line(conn, "s1", cid, 0, 0, 10, "aaaaaaaaaa", "done")
        _line(conn, "s2", cid, 1, 10, 20, "bbbbbbbbbb", "unprocessed")
    # A whole-chapter file nobody recorded as finished must not read as progress.
    chapter_dir = get_chapter_dir(pid, cid)
    chapter_dir.mkdir(parents=True, exist_ok=True)
    (chapter_dir / "chapter.wav").write_bytes(b"RIFF not a recorded render")
    orchestrator.hold_recovery([_render(chapter_id=cid, project_id=pid)])

    job = orchestrator.held_recovery()[0]

    assert job["title"] == "The Long Road"
    assert job["percent_complete"] == 50


def test_boot_recovers_straight_away_when_the_setting_is_off():
    orchestrator = MagicMock()
    orchestrator.recover.return_value = ["a"]
    contexts = [_render()]
    with patch("app.orchestration.scheduler.orchestrator.create_orchestrator", return_value=orchestrator):
        run_startup_recovery(contexts)
    orchestrator.recover.assert_called_once_with(contexts=contexts)
    orchestrator.hold_recovery.assert_not_called()


def test_boot_holds_the_jobs_when_the_setting_is_on(ask_first):
    orchestrator = MagicMock()
    orchestrator.hold_recovery.return_value = ["held-1"]
    contexts = [_render()]
    with patch("app.orchestration.scheduler.orchestrator.create_orchestrator", return_value=orchestrator):
        run_startup_recovery(contexts)
    orchestrator.hold_recovery.assert_called_once_with(contexts)
    orchestrator.recover.assert_not_called()


def test_routes_list_resume_and_discard_through_the_orchestrator(orchestrator, progress_service, monkeypatch):
    progress_service.reconcile.return_value = {"artifact_state": "valid", "can_reuse": True}
    monkeypatch.setattr("app.orchestration.scheduler.orchestrator.create_orchestrator", lambda: orchestrator)

    assert client.get("/api/processing_queue/interrupted").json()["jobs"] == []

    orchestrator.hold_recovery([_render(custom_title="Chapter 4")])
    listed = client.get("/api/processing_queue/interrupted")
    assert [job["title"] for job in listed.json()["jobs"]] == ["Chapter 4"]
    assert listed.headers["cache-control"] == "no-store"

    resumed = client.post("/api/processing_queue/interrupted/resume")
    assert resumed.json() == {"status": "ok", "action": "resume", "job_ids": ["held-1"]}
    assert client.get("/api/processing_queue/interrupted").json()["jobs"] == []

    orchestrator.hold_recovery([_render("held-2")])
    assert client.post("/api/processing_queue/interrupted/discard").json()["job_ids"] == ["held-2"]
    assert client.post("/api/processing_queue/interrupted/pause").status_code == 404


def test_the_setting_is_saved_through_the_settings_route(ask_first):
    response = client.post("/api/settings", json={"ask_before_resuming_jobs": False})
    assert response.status_code == 200
    assert get_settings()["ask_before_resuming_jobs"] is False


def test_a_resume_that_fails_part_way_holds_only_the_jobs_not_submitted(
    clean_db, orchestrator, progress_service, monkeypatch
):
    from app.orchestration.scheduler.recovery import load_held_record

    monkeypatch.setattr(orchestrator, "submit", lambda task: None)
    for job_id in ("part-1", "part-2", "part-3"):
        upsert_queue_row(job_id, status="running", custom_title=job_id, engine="xtts")

    def publish(**kwargs):
        if kwargs["job_id"] == "part-2":
            raise RuntimeError("publish failed")

    progress_service.publish.side_effect = publish
    orchestrator.hold_recovery([_render("part-1"), _render("part-2"), _render("part-3")])

    with pytest.raises(RuntimeError):
        orchestrator.resume_held_recovery()

    assert [job["id"] for job in orchestrator.held_recovery()] == ["part-2", "part-3"]
    assert [c.task_id for c in load_held_record()] == ["part-2", "part-3"]
    assert orchestrator.discard_held_recovery() == ["part-2", "part-3"]
    assert _row_status("part-1") == "running"


def test_a_resumed_job_that_cannot_be_started_is_shown_as_failed(clean_db, orchestrator, progress_service, monkeypatch):
    upsert_queue_row("no-start", status="cancelled", custom_title="no-start", engine="xtts")

    def cannot_rebuild(_context):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(orchestrator, "_reconstruct_task", cannot_rebuild)
    orchestrator.hold_recovery([_render("no-start")])
    orchestrator.resume_held_recovery()

    assert _row_status("no-start") == "failed"
