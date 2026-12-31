"""Wrong behaviour found on a full walk of the app before 2.0."""
from __future__ import annotations

import json
import sqlite3
import zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.api.routers import generation_shared
from app.api.web import app
from app.db.chapters import create_chapter, get_chapter, update_chapter
from app.db.projects import create_project
from app.db.queue import update_queue_item, upsert_queue_row
from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segments_status_bulk

client = TestClient(app)


def _bridge(registry, enabled=True):
    bridge = MagicMock()
    bridge.describe_registry.return_value = registry
    bridge.is_engine_enabled.return_value = enabled and bool(registry)
    return bridge


def test_queueing_before_engines_report_says_they_are_starting():
    bridge = _bridge([])
    watchdog = MagicMock()
    watchdog.is_circuit_open.return_value = False
    with patch("app.engines.watchdog.get_watchdog", return_value=watchdog), \
         patch("app.engines.registry.load_engine_registry", return_value={}), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch.object(generation_shared, "create_voice_bridge", return_value=bridge), \
         patch("app.engines.voice_engines.resolve_profile_engine", return_value="xtts"):
        errors = [
            generation_shared._validate_generation_engines("c", "Voice", []),
            generation_shared._ensure_engines_enabled(["xtts"]),
        ]
    for error in errors:
        body = json.loads(error.body)
        assert body["message"] == "Engines are still starting. Try again in a moment."


def test_a_restarting_server_with_a_cached_list_says_engines_are_starting():
    # Right after a crash the list is still cached, then comes back empty.
    bridge = _bridge([{"engine_id": "xtts", "display_name": "XTTS", "enabled": True}], enabled=False)
    watchdog = MagicMock()
    watchdog.is_circuit_open.return_value = False
    watchdog.is_healthy.return_value = False
    with patch("app.engines.watchdog.get_watchdog", return_value=watchdog), \
         patch("app.engines.registry.load_engine_registry", return_value={"xtts": object()}), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch.object(generation_shared, "create_voice_bridge", return_value=bridge), \
         patch("app.engines.voice_engines.resolve_profile_engine", return_value="xtts"):
        error = generation_shared._validate_generation_engines("c", "Voice", [])
    assert json.loads(error.body)["message"] == "Engines are still starting. Try again in a moment."


def test_a_server_that_stops_between_the_two_looks_is_not_called_disabled():
    bridge = _bridge([{"engine_id": "xtts", "display_name": "XTTS", "enabled": True}], enabled=False)
    watchdog = MagicMock()
    watchdog.is_circuit_open.return_value = False
    watchdog.is_healthy.return_value = True
    with patch("app.engines.watchdog.get_watchdog", return_value=watchdog), \
         patch("app.engines.registry.load_engine_registry", side_effect=[{"xtts": object()}, {}, {}]), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch.object(generation_shared, "create_voice_bridge", return_value=bridge), \
         patch("app.engines.voice_engines.resolve_profile_engine", return_value="xtts"):
        error = generation_shared._validate_generation_engines("c", "Voice", [])
    assert error.status_code == 503


def test_a_disabled_engine_keeps_its_own_message():
    bridge = _bridge([{"engine_id": "xtts", "display_name": "XTTS", "enabled": False}], enabled=False)
    with patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch("app.engines.voice_engines.resolve_profile_engine", return_value="xtts"), \
         patch.object(generation_shared, "create_voice_bridge", return_value=bridge):
        error = generation_shared._validate_generation_engines("c", "Voice", [])
    assert "XTTS is disabled" in json.loads(error.body)["message"]


def _errored_chapter(name):
    pid = create_project(name)
    cid = create_chapter(pid, "Rain", text_content="One line. Two lines.")
    sync_chapter_segments(cid, "One line. Two lines.")
    update_chapter(cid, audio_status="error")
    ids = [s["id"] for s in get_chapter_segments(cid)]
    update_segments_status_bulk(ids, cid, "failed")
    return pid, cid, ids


def _finish_line_job(pid, cid, ids, job_id):
    upsert_queue_row(job_id, project_id=pid, chapter_id=cid, status="running", engine="xtts")
    update_queue_item(job_id, "done", chapter_scoped=False)


def test_line_retry_lifts_the_chapter_error_only_when_no_line_is_failed():
    pid, cid, ids = _errored_chapter("retry")
    update_segments_status_bulk(ids[:1], cid, "done")
    _finish_line_job(pid, cid, ids, "line-1")
    assert get_chapter(cid)["audio_status"] == "error"

    update_segments_status_bulk(ids, cid, "done")
    _finish_line_job(pid, cid, ids, "line-2")
    chapter = get_chapter(cid)
    assert chapter["audio_status"] == "unprocessed"
    assert chapter["audio_file_path"] is None


def _queue_line(segment_id):
    from app.api.routers import generation_segments

    with patch.object(generation_segments, "create_orchestrator"), \
         patch.object(generation_segments, "_validate_generation_engines", return_value=None), \
         patch.object(generation_segments, "_ensure_engines_enabled", return_value=None):
        response = client.post("/api/segments/generate", data={"segment_ids": segment_id, "speaker_profile": "Voice"})
    return response.json()["job_id"]


def test_queueing_one_failed_line_keeps_the_error_until_none_is_failed():
    _, cid, ids = _errored_chapter("queue-retry")

    first = _queue_line(ids[0])
    assert get_chapter(cid)["audio_status"] == "error"
    update_segments_status_bulk(ids[:1], cid, "done")
    update_queue_item(first, "done", chapter_scoped=False)
    assert get_chapter(cid)["audio_status"] == "error"

    second = _queue_line(ids[1])
    update_segments_status_bulk(ids[1:], cid, "done")
    update_queue_item(second, "done", chapter_scoped=False)
    assert get_chapter(cid)["audio_status"] == "unprocessed"


def test_an_errored_chapter_with_no_failed_line_is_lifted_when_a_line_renders():
    _, cid, ids = _errored_chapter("queue-fine")
    update_segments_status_bulk(ids, cid, "done")

    job = _queue_line(ids[0])
    update_queue_item(job, "done", chapter_scoped=False)

    assert get_chapter(cid)["audio_status"] == "unprocessed"


def _attention(pid):
    project = next(p for p in client.get("/api/projects").json() if p["id"] == pid)
    return [{k: v for k, v in c.items() if k != "failed_at"} for c in project["needs_attention"]]


def test_projects_list_names_chapters_until_nothing_in_them_is_failed():
    pid, cid, ids = _errored_chapter("attention")
    update_chapter(cid, audio_status="unprocessed")
    assert _attention(pid) == [
        {"chapter_id": cid, "title": "Rain", "failed_lines": len(ids), "total_lines": len(ids)}
    ]

    update_segments_status_bulk(ids[:1], cid, "done")
    _finish_line_job(pid, cid, ids, "other-line")
    assert _attention(pid)[0]["failed_lines"] == len(ids) - 1

    update_segments_status_bulk(ids, cid, "done")
    _finish_line_job(pid, cid, ids, "last-line")
    assert _attention(pid) == []


def test_a_render_that_failed_without_marking_lines_is_listed():
    pid = create_project("whole")
    cid = create_chapter(pid, "Long Stair", text_content="A line.")
    upsert_queue_row("whole-job", project_id=pid, chapter_id=cid, status="running", engine="xtts")
    update_queue_item("whole-job", "failed", error="boom")
    assert [(c["chapter_id"], c["failed_lines"]) for c in _attention(pid)] == [(cid, 0)]


def test_every_demo_voice_names_a_default_variant_it_has(tmp_path):
    with zipfile.ZipFile(Path(__file__).parents[2] / "demo" / "demo.zip") as bundle:
        names = bundle.namelist()
        bundle.extract("audiobook_studio.db", tmp_path)
    with sqlite3.connect(tmp_path / "audiobook_studio.db") as conn:
        rows = conn.execute("SELECT name, default_profile_name FROM speakers").fetchall()
    for voice, default in rows:
        variant = default.split(" - ", 1)[1] if " - " in default else "Default"
        assert f"voices/{voice}/{variant}/profile.json" in names, (voice, default)
