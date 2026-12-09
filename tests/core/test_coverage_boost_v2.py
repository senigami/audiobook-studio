import pytest
from fastapi.testclient import TestClient
from app.api.web import app

client = TestClient(app)

@pytest.fixture(autouse=True)
def mock_state(tmp_path, monkeypatch):
    test_state = tmp_path / "state.json"
    monkeypatch.setattr("app.db.state.STATE_FILE", test_state)
    monkeypatch.setattr("app.db.legacy_migration.CHAPTER_DIR", tmp_path / "chapters")
    monkeypatch.setattr("app.db.legacy_migration.AUDIO_OUT_DIR", tmp_path / "audio_out")

    (tmp_path / "chapters").mkdir(parents=True, exist_ok=True)
    (tmp_path / "reports").mkdir(parents=True, exist_ok=True)
    (tmp_path / "audio_out").mkdir(parents=True, exist_ok=True)
    return tmp_path


def test_migration_coverage(mock_state):
    from app.db.legacy_migration import import_legacy_filesystem_data
    from app.db.chapters import list_chapters

    # Create a dummy chapter file
    (mock_state / "chapters").mkdir(parents=True, exist_ok=True)
    (mock_state / "chapters" / "legacy.txt").write_text("Legacy content")

    # Create matching audio
    (mock_state / "audio_out").mkdir(parents=True, exist_ok=True)
    (mock_state / "audio_out" / "legacy.mp3").write_text("audio data")

    res = import_legacy_filesystem_data()
    assert res["status"] == "success"
    assert res["message"] == f"Successfully imported 1 chapters into Project {res['project_id']}."

    # The imported chapter should carry the real text content and be matched
    # to the sibling audio file (audio_status "done", not "unprocessed").
    chapters = list_chapters(res["project_id"])
    assert len(chapters) == 1
    assert chapters[0]["title"] == "legacy"
    assert chapters[0]["text_content"] == "Legacy content"
    assert chapters[0]["audio_status"] == "done"
    assert chapters[0]["audio_file_path"] == "legacy.mp3"
