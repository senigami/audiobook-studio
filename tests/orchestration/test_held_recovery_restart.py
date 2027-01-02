"""Held jobs across restarts: the real startup handler, run more than once."""
import threading
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import app.api.web as web
import app.orchestration.scheduler.orchestrator as orch_mod
from app.db import get_connection
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.queue import upsert_queue_row
from app.db.state import load_state, save_state, update_settings
from app.orchestration.scheduler.recovery import load_held_record, save_held_record
from app.orchestration.scheduler.resources import set_paused

client = TestClient(web.app)


def _restart():
    """A new process: no orchestrator in memory, then the real startup handler."""
    orch_mod._GLOBAL_ORCHESTRATOR = None
    with patch("app.core.boot.boot_studio"), patch("app.engines.proc_utils.terminate_all_subprocesses"):
        web.startup_event()
        for thread in threading.enumerate():
            if thread.name == "StudioBoot":
                thread.join(timeout=10)


def _held_ids():
    return sorted(job["id"] for job in client.get("/api/processing_queue/interrupted").json()["jobs"])


@pytest.fixture
def chapters(clean_db):
    update_settings({"ask_before_resuming_jobs": True, "is_paused": False})
    save_held_record([])
    pid = create_project("Book")
    yield pid, create_chapter(pid, "One"), create_chapter(pid, "Two")
    update_settings({"ask_before_resuming_jobs": False})
    save_held_record([])
    set_paused(False)


def _running_row(job_id, pid, cid):
    upsert_queue_row(job_id, project_id=pid, chapter_id=cid, status="running", engine="xtts")


def test_held_jobs_survive_two_restarts_newest_per_chapter(chapters):
    pid, one, two = chapters
    _running_row("old-one", pid, one)
    _restart()
    assert _held_ids() == ["old-one"]

    # Unanswered, then chapter one is queued and cut off again, and chapter two too.
    _running_row("new-one", pid, one)
    _running_row("only-two", pid, two)
    _restart()
    _restart()

    assert _held_ids() == ["new-one", "only-two"]


@pytest.mark.parametrize("action", ["resume", "discard"])
def test_the_record_clears_once_the_jobs_are_answered(chapters, monkeypatch, action):
    pid, one, _two = chapters
    _running_row("old-one", pid, one)
    _restart()
    assert [c.task_id for c in load_held_record()] == ["old-one"]
    monkeypatch.setattr(orch_mod.TaskOrchestrator, "_reconstruct_task", lambda self, context: None)

    assert client.post(f"/api/processing_queue/interrupted/{action}").json()["job_ids"] == ["old-one"]

    assert load_held_record() == []
    _restart()
    assert _held_ids() == []


def test_a_setting_turned_off_in_between_recovers_the_held_jobs(chapters, monkeypatch):
    pid, one, _two = chapters
    _running_row("old-one", pid, one)
    _restart()
    update_settings({"ask_before_resuming_jobs": False})
    seen = []
    monkeypatch.setattr(orch_mod.TaskOrchestrator, "recover", lambda self, contexts=None: seen.extend(contexts) or [])

    _restart()

    assert [c.task_id for c in seen] == ["old-one"]
    assert load_held_record() == []


def test_recovery_disabled_leaves_the_record_alone(chapters, monkeypatch):
    pid, one, _two = chapters
    _running_row("old-one", pid, one)
    _restart()
    monkeypatch.setenv("STUDIO_RECOVER_ON_STARTUP", "0")

    _restart()

    assert _held_ids() == []
    assert [c.task_id for c in load_held_record()] == ["old-one"]


@pytest.mark.parametrize("record", [
    "nonsense", {"version": 99, "jobs": []}, {"version": 1, "jobs": [{"task_id": 5}, "x"]},
])
def test_an_unreadable_record_never_blocks_startup(chapters, record, caplog):
    pid, one, _two = chapters
    state = load_state()
    state["held_recovery"] = record
    save_state(state)
    _running_row("old-one", pid, one)

    _restart()

    assert _held_ids() == ["old-one"]
    assert "held-jobs record" in caplog.text


@pytest.mark.parametrize("case", ["nothing", "disabled", "raised"])
def test_the_list_says_when_startup_recovery_is_done(orchestrator, monkeypatch, case):
    from app.core import boot

    monkeypatch.setattr(boot, "_recovery_settled", threading.Event())
    monkeypatch.setattr(orch_mod, "create_orchestrator", lambda: orchestrator)
    assert client.get("/api/processing_queue/interrupted").json() == {"jobs": [], "ready": False}
    contexts = []
    if case == "disabled":
        monkeypatch.setenv("STUDIO_RECOVER_ON_STARTUP", "0")
    if case == "raised":
        contexts = [object()]
        monkeypatch.setattr(orchestrator, "recover", lambda **_kw: (_ for _ in ()).throw(RuntimeError("boom")))

    boot.run_startup_recovery(contexts)

    assert client.get("/api/processing_queue/interrupted").json() == {"jobs": [], "ready": True}


@pytest.mark.parametrize("failures", [1, 2])
def test_a_failed_write_keeps_the_older_held_jobs(chapters, monkeypatch, failures):
    import app.db.state as state_mod

    pid, one, two = chapters
    _running_row("older", pid, one)
    _restart()
    real_save = state_mod.save_state
    failed = []

    def save_state_failing(state):
        # Only writes of the held record: the disk refuses that many of them.
        if "held_recovery" in state and len(state["held_recovery"]["jobs"]) == 2 and len(failed) < failures:
            failed.append(True)
            raise OSError("disk full")
        real_save(state)

    monkeypatch.setattr(state_mod, "save_state", save_state_failing)
    _running_row("newer", pid, two)

    _restart()

    assert len(failed) == failures
    assert _held_ids() == ["newer", "older"]
    assert "older" in [c.task_id for c in load_held_record()]


def test_a_held_job_whose_chapter_is_gone_is_dropped_not_offered(chapters, caplog):
    from app.db.chapters import delete_chapter

    pid, one, two = chapters
    _running_row("gone", pid, one)
    _running_row("kept", pid, two)
    _restart()
    delete_chapter(one)

    with caplog.at_level("INFO"):
        assert _held_ids() == ["kept"]

    assert [c.task_id for c in load_held_record()] == ["kept"]
    assert "gone" in caplog.text
    _restart()
    assert _held_ids() == ["kept"]
