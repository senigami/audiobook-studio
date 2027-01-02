"""A book's finishing settings: read, saved, validated, and used by the assemble route."""
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core.config import get_chapter_dir
from app.db.chapters import create_chapter, update_chapter
from app.db.projects import create_project
from app.storage.manager import get_storage_manager
from app.orchestration.scheduler.orchestrator import TaskOrchestrator

client = TestClient(app)


def _book() -> str:
    pid = create_project("Book")
    cid = create_chapter(pid, "One")
    chap_dir = get_chapter_dir(pid, cid)
    chap_dir.mkdir(parents=True, exist_ok=True)
    (chap_dir / "chapter.wav").write_bytes(b"RIFF")
    update_chapter(cid, audio_status="done", audio_file_path="chapter.wav")
    return pid


def _submitted_task(pid: str, monkeypatch):
    orchestrator = MagicMock(spec=TaskOrchestrator)
    monkeypatch.setattr("app.api.routers.projects_assembly.create_orchestrator", lambda: orchestrator)
    response = client.post(f"/api/projects/{pid}/assemble")
    assert response.status_code == 200, response.text
    return orchestrator.submit.call_args.args[0]


def test_a_new_book_reads_the_defaults_and_lists_the_presets(clean_db):
    pid = create_project("Book")
    body = client.get(f"/api/projects/{pid}/finishing").json()
    assert body["settings"]["version"] == 1
    assert body["settings"]["export_preset"] == "m4b"
    assert [p["id"] for p in body["presets"]] == ["m4b", "acx", "podcast", "custom"]


def test_saving_a_preset_is_read_back(clean_db):
    pid = create_project("Book")
    saved = client.put(f"/api/projects/{pid}/finishing", json={"export_preset": "acx"})
    assert saved.status_code == 200
    assert client.get(f"/api/projects/{pid}/finishing").json()["settings"]["export_preset"] == "acx"


@pytest.mark.parametrize("body", [{"export_preset": "flac"}, {"export_preset": "custom", "custom": {"bitrate_kbps": 5}}])
def test_a_bad_value_is_refused_and_nothing_is_saved(clean_db, body):
    pid = create_project("Book")
    response = client.put(f"/api/projects/{pid}/finishing", json=body)
    assert response.status_code == 400
    assert client.get(f"/api/projects/{pid}/finishing").json()["settings"]["export_preset"] == "m4b"


def test_settings_for_a_missing_book_are_not_found(clean_db):
    assert client.get("/api/projects/nope/finishing").status_code == 404
    assert client.put("/api/projects/nope/finishing", json={"export_preset": "acx"}).status_code == 404


def test_stored_settings_from_another_version_read_as_the_defaults(clean_db):
    pid = create_project("Book")
    root = get_storage_manager().get_project_context(pid).root
    (root / "finishing.json").write_text('{"version": 99, "export_preset": "acx"}', encoding="utf-8")
    assert client.get(f"/api/projects/{pid}/finishing").json()["settings"]["export_preset"] == "m4b"


def test_settings_are_kept_in_the_books_own_folder(clean_db):
    pid = create_project("Book")
    client.put(f"/api/projects/{pid}/finishing", json={"export_preset": "podcast"})
    root = get_storage_manager().get_project_context(pid).root
    assert '"version": 1' in (root / "finishing.json").read_text(encoding="utf-8")
    assert [p.name for p in root.iterdir() if p.name.endswith(".tmp")] == []


def test_a_book_with_no_settings_assembles_an_m4b_with_no_preset(clean_db, monkeypatch):
    task = _submitted_task(_book(), monkeypatch)
    assert task.export_preset is None
    assert Path(task.output_path).suffix == ".m4b"


def test_the_saved_preset_reaches_the_assembly_task(clean_db, monkeypatch):
    pid = _book()
    client.put(f"/api/projects/{pid}/finishing", json={"export_preset": "acx"})
    task = _submitted_task(pid, monkeypatch)
    assert task.export_preset["format"] == "mp3_chapters"
    assert Path(task.output_path).suffix == ".zip"


def test_silence_trim_is_off_until_a_strength_is_saved_and_then_reaches_the_task(clean_db, monkeypatch):
    pid = _book()
    assert client.get(f"/api/projects/{pid}/finishing").json()["settings"]["silence_trim"] == "off"
    assert _submitted_task(pid, monkeypatch).silence_trim == "off"

    assert client.put(f"/api/projects/{pid}/finishing", json={"silence_trim": "medium"}).status_code == 200
    assert _submitted_task(pid, monkeypatch).silence_trim == "medium"


def test_an_unknown_trim_strength_is_refused(clean_db):
    pid = create_project("Book")
    assert client.put(f"/api/projects/{pid}/finishing", json={"silence_trim": "brutal"}).status_code == 400
    assert client.get(f"/api/projects/{pid}/finishing").json()["settings"]["silence_trim"] == "off"


def test_normalize_is_off_until_switched_on_and_then_reaches_the_task(clean_db, monkeypatch):
    pid = _book()
    assert client.get(f"/api/projects/{pid}/finishing").json()["settings"]["normalize_loudness"] is False
    assert _submitted_task(pid, monkeypatch).normalize_loudness is False

    assert client.put(f"/api/projects/{pid}/finishing", json={"normalize_loudness": True}).status_code == 200
    assert _submitted_task(pid, monkeypatch).normalize_loudness is True
    assert client.put(f"/api/projects/{pid}/finishing", json={"normalize_loudness": "yes"}).status_code == 400


def test_a_zip_assembly_is_listed_served_and_deleted(clean_db):
    from app.core.config import get_project_m4b_dir

    pid = create_project("Book")
    (get_project_m4b_dir(pid) / "Book_1.zip").write_bytes(b"PK")
    listed = client.get(f"/api/projects/{pid}/audiobooks").json()
    assert [(a["filename"], a["download_filename"]) for a in listed] == [("Book_1.zip", "Book_1.zip")]
    assert client.get(listed[0]["url"]).content == b"PK"
    assert client.delete(f"/api/audiobook/Book_1.zip?project_id={pid}").status_code == 200
    assert client.get(f"/api/projects/{pid}/audiobooks").json() == []
