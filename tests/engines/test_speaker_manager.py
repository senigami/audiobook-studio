import pytest
import json
from fastapi.testclient import TestClient
from pathlib import Path
import os

# Import the app
from app.api.web import app
from app.core.config import VOICES_DIR

client = TestClient(app)

@pytest.fixture
def mock_voices(tmp_path, monkeypatch):
    import app.core.config
    import app.api.web
    import app.api.routers.voices
    import app.api.routers.voices_helpers
    import app.db.speakers

    voices_dir = (tmp_path / "voices").resolve()
    voices_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(app.api.web, "VOICES_DIR", voices_dir)
    monkeypatch.setattr(app.core.config, "VOICES_DIR", voices_dir)
    monkeypatch.setattr(app.api.routers.voices, "VOICES_DIR", voices_dir)
    monkeypatch.setattr(app.api.routers.voices_helpers, "VOICES_DIR", voices_dir)
    # app.db.speakers uses config.VOICES_DIR directly, so patching config is sufficient.
    monkeypatch.setattr(app.db.speakers, "config", app.core.config)
    return voices_dir

def test_create_speaker_auto_links_existing_unassigned_profile(mock_voices):
    # 1. Create an unassigned profile directory on disk (v2 layout: voices/Name/Default)
    profile_name = "UnassignedSpeaker"
    voice_root = mock_voices / profile_name
    profile_dir = voice_root / "Default"
    profile_dir.mkdir(parents=True, exist_ok=True)
    (voice_root / "voice.json").write_text(json.dumps({"version": 2, "name": profile_name}))

    meta = {
        "variant_name": "Default",
        "speed": 1.2,
        "test_text": "Existing text"
    }
    (profile_dir / "profile.json").write_text(json.dumps(meta))

    # 2. Create a speaker with the same name via API
    response = client.post(
        "/api/speakers",
        data={"name": profile_name, "adopt_unassigned": "true"}
    )
    assert response.status_code == 200
    speaker_id = response.json()["id"]

    # 3. Verify it linked instead of creating a new one
    # Note: profile.json is in Default/
    updated_meta = json.loads((profile_dir / "profile.json").read_text())
    assert updated_meta["speaker_id"] == speaker_id
    assert updated_meta["speed"] == 1.2 # Preserved
    assert updated_meta["test_text"] == "Existing text" # Preserved

def test_create_speaker_never_adopts_unassigned_profile_without_the_flag(mock_voices):
    # A plain create must not take over a voice the user already has: a client
    # that cleans up its own new profile would otherwise delete it.
    voice_root = mock_voices / "Rachel"
    profile_dir = voice_root / "Default"
    profile_dir.mkdir(parents=True, exist_ok=True)
    (voice_root / "voice.json").write_text(json.dumps({"version": 2, "name": "Rachel"}))
    original = json.dumps({"variant_name": "Default", "speed": 1.2})
    (profile_dir / "profile.json").write_text(original)

    response = client.post("/api/speakers", data={"name": "Rachel"})
    assert response.status_code == 200
    speaker_id = response.json()["id"]

    assert response.json()["profile_name"] == "Rachel_1"
    new_meta = json.loads((mock_voices / "Rachel_1" / "Default" / "profile.json").read_text())
    assert new_meta["speaker_id"] == speaker_id
    assert (profile_dir / "profile.json").read_text() == original

def test_create_speaker_creates_default_profile(mock_voices):
    speaker_name = "NewVoice"

    # 1. Create a speaker via API
    response = client.post(
        "/api/speakers",
        data={"name": speaker_name}
    )
    assert response.status_code == 200
    speaker_id = response.json()["id"]

    # 2. Verify profile directory was created automatically (v2 layout: voices/Name/Default)
    profile_dir = mock_voices / speaker_name / "Default"
    assert profile_dir.exists()

    # 3. Verify profile.json contains correct mapping
    meta = json.loads((profile_dir / "profile.json").read_text())
    assert meta["speaker_id"] == speaker_id
    assert meta["variant_name"] == "Default"
    assert meta["speed"] == 1.0

def test_create_speaker_handles_collision(mock_voices):
    # 1. Create an ALREADY ASSIGNED profile directory on disk
    existing_name = "CollisionTest"
    voice_root = mock_voices / existing_name
    profile_dir = voice_root / "Default"
    profile_dir.mkdir(parents=True, exist_ok=True)
    (voice_root / "voice.json").write_text(json.dumps({"version": 2, "name": existing_name}))

    meta = {
        "speaker_id": "already-assigned-id",
        "variant_name": "Default"
    }
    (profile_dir / "profile.json").write_text(json.dumps(meta))

    # 2. Create a new speaker with the same name
    response = client.post(
        "/api/speakers",
        data={"name": existing_name}
    )
    assert response.status_code == 200
    speaker_id = response.json()["id"]

    # 3. Verify a NEW profile directory was created with a suffix
    # In v2, it creates "CollisionTest_1/Default"
    new_profile_dir = mock_voices / f"{existing_name}_1" / "Default"
    assert new_profile_dir.exists()

    new_meta = json.loads((new_profile_dir / "profile.json").read_text())
    assert new_meta["speaker_id"] == speaker_id

    # Original should be untouched
    old_meta = json.loads((profile_dir / "profile.json").read_text())
    assert old_meta["speaker_id"] == "already-assigned-id"
