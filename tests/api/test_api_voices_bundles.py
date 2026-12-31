import pytest
import json
import io
import zipfile
from pathlib import Path
from unittest.mock import patch, MagicMock


def _make_voice_json(voice_name: str) -> dict:
    """Build a schema-valid v1 voice.json for use in export tests."""
    voice_id = voice_name.lower().replace(" ", "-")
    return {
        "spec": "audiobook-studio-voice",
        "spec_version": "1.0",
        "taxonomy_version": "1.0",
        "id": voice_id,
        "name": voice_name,
        "description": f"Test voice {voice_name}.",
        "image": "icon.png",
        "samples": [{"path": "samples/preview.mp3", "text": "Test.", "primary": True}],
        "languages": ["en-US"],
        "attributes": {
            "class": "human",
            "gender": "neutral",
            "age": "adult",
        },
        "tags": [],
    }


def _write_voice_root(root: Path, voice_name: str = "Dracula") -> Path:
    voice_root = root / voice_name
    default_dir = voice_root / "Default"
    angry_dir = voice_root / "Angry"
    default_dir.mkdir(parents=True)
    angry_dir.mkdir(parents=True)
    (voice_root / "voice.json").write_text(json.dumps(_make_voice_json(voice_name)))
    # state.json tracks default_variant (D8 split)
    (voice_root / "state.json").write_text(json.dumps({"default_variant": "Default"}))
    (default_dir / "profile.json").write_text(json.dumps({
        "variant_name": "Default",
        "engine": "xtts",
    }))
    (default_dir / "latent.pth").write_bytes(b"latent")
    (default_dir / "sample.mp3").write_bytes(b"mp3")
    (default_dir / "sample.wav").write_bytes(b"preview")
    (default_dir / "source.wav").write_bytes(b"source")
    (angry_dir / "profile.json").write_text(json.dumps({
        "variant_name": "Angry",
        "engine": "xtts",
    }))
    (angry_dir / "source.wav").write_bytes(b"angry-source")
    return voice_root


def _zip_names(response) -> set[str]:
    with zipfile.ZipFile(io.BytesIO(response.content)) as zf:
        return set(zf.namelist())


def test_export_voice_bundle_excludes_source_wavs_by_default(clean_db, voices_root, client):
    voices_root.mkdir()
    _write_voice_root(voices_root)

    response = client.get("/api/voices/Dracula/bundle/download")

    assert response.status_code == 200
    names = _zip_names(response)
    assert "bundle.json" in names
    assert "voice.json" in names
    assert "Default/profile.json" in names
    assert "Default/latent.pth" in names
    assert "Default/sample.mp3" in names
    assert "Default/sample.wav" in names
    assert "Default/source.wav" not in names
    assert "Angry/source.wav" not in names


def test_export_voice_bundle_includes_source_wavs_when_requested(clean_db, voices_root, client):
    voices_root.mkdir()
    _write_voice_root(voices_root)

    response = client.get("/api/voices/Dracula/bundle/download?include_source_wavs=true")

    assert response.status_code == 200
    names = _zip_names(response)
    assert "Default/source.wav" in names
    assert "Angry/source.wav" in names


def test_export_voice_bundle_includes_engine_declared_test_sample(installed_cloud_engine, clean_db, voices_root, client):
    voices_root.mkdir()
    voice_root = voices_root / "CloudVoice"
    default_dir = voice_root / "Default"
    default_dir.mkdir(parents=True)
    (voice_root / "voice.json").write_text(json.dumps(_make_voice_json("CloudVoice")))
    (voice_root / "state.json").write_text(json.dumps({"default_variant": "Default"}))
    (default_dir / "profile.json").write_text(json.dumps({
        "variant_name": "Default",
        "engine": "voxtral",
    }))
    (default_dir / "voice.wav").write_bytes(b"voice reference")
    (default_dir / "sample.mp3").write_bytes(b"mp3")

    response = client.get("/api/voices/CloudVoice/bundle/download")

    assert response.status_code == 200
    names = _zip_names(response)
    assert "Default/voice.wav" in names


def test_export_voice_bundle_rejects_traversal(clean_db, voices_root, client):
    voices_root.mkdir()
    from app.domain.voices.bundles import VoiceBundleError, export_voice_bundle

    with pytest.raises(VoiceBundleError):
        export_voice_bundle(voices_root, "../escape")


def test_import_voice_bundle_duplicate_creates_suffixed_copy(clean_db, voices_root, client):
    voices_root.mkdir()
    _write_voice_root(voices_root)
    export_response = client.get("/api/voices/Dracula/bundle/download?include_source_wavs=true")

    response = client.post(
        "/api/voices/bundle/import",
        files={"file": ("dracula.voice.zip", io.BytesIO(export_response.content), "application/zip")},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["voice_name"] == "Dracula 2"
    assert payload["was_renamed"] is True
    assert (voices_root / "Dracula").exists()
    assert (voices_root / "Dracula 2" / "Default" / "latent.pth").exists()
    assert (voices_root / "Dracula 2" / "Angry" / "source.wav").exists()
    imported_manifest = json.loads((voices_root / "Dracula 2" / "voice.json").read_text())
    assert imported_manifest["name"] == "Dracula 2"
    # D8: default_variant lives in state.json, NOT in voice.json
    assert "default_variant" not in imported_manifest
    imported_state = json.loads((voices_root / "Dracula 2" / "state.json").read_text())
    assert imported_state["default_variant"] == "Default"


def test_import_voice_bundle_rejects_invalid_archives(clean_db, voices_root, client):
    voices_root.mkdir()

    malformed = client.post(
        "/api/voices/bundle/import",
        files={"file": ("bad.zip", io.BytesIO(b"not a zip"), "application/zip")},
    )
    assert malformed.status_code == 400

    missing_voice = io.BytesIO()
    with zipfile.ZipFile(missing_voice, "w") as zf:
        zf.writestr("Default/profile.json", "{}")
    response = client.post(
        "/api/voices/bundle/import",
        files={"file": ("missing.voice.zip", io.BytesIO(missing_voice.getvalue()), "application/zip")},
    )
    assert response.status_code == 400
    assert response.json()["message"] == "Invalid voice bundle."

    traversal = io.BytesIO()
    with zipfile.ZipFile(traversal, "w") as zf:
        zf.writestr("voice.json", json.dumps({"name": "Evil"}))
        zf.writestr("../escape.txt", "nope")
        zf.writestr("Default/profile.json", "{}")
    response = client.post(
        "/api/voices/bundle/import",
        files={"file": ("traversal.voice.zip", io.BytesIO(traversal.getvalue()), "application/zip")},
    )
    assert response.status_code == 400

    missing_profile = io.BytesIO()
    with zipfile.ZipFile(missing_profile, "w") as zf:
        zf.writestr("voice.json", json.dumps({"name": "NoProfile"}))
        zf.writestr("Default/sample.wav", b"preview")
    response = client.post(
        "/api/voices/bundle/import",
        files={"file": ("missing-profile.voice.zip", io.BytesIO(missing_profile.getvalue()), "application/zip")},
    )
    assert response.status_code == 400
    assert response.json()["message"] == "Invalid voice bundle."

    unsupported_binary = io.BytesIO()
    with zipfile.ZipFile(unsupported_binary, "w") as zf:
        zf.writestr("voice.json", json.dumps({"name": "UnsupportedBinary"}))
        zf.writestr("Default/profile.json", "{}")
        zf.writestr("Default/model.bin", b"unsupported")
    response = client.post(
        "/api/voices/bundle/import",
        files={"file": ("unsupported.voice.zip", io.BytesIO(unsupported_binary.getvalue()), "application/zip")},
    )
    assert response.status_code == 400


def test_imported_latent_voice_lists_ready_without_rebuild(clean_db, voices_root, client):
    source_root = voices_root / "source"
    source_root.mkdir(parents=True)
    _write_voice_root(source_root, "LatentVoice")

    from app.domain.voices.bundles import export_voice_bundle
    bundle = export_voice_bundle(source_root, "LatentVoice")

    response = client.post(
        "/api/voices/bundle/import",
        files={"file": ("latent.voice.zip", io.BytesIO(bundle), "application/zip")},
    )
    assert response.status_code == 200

    bridge = MagicMock()
    bridge.check_readiness.return_value = (True, "ready")
    with patch("app.engines.bridge.create_voice_bridge", return_value=bridge):
        profiles = client.get("/api/speaker-profiles").json()

    profile = next(p for p in profiles if p["name"] == "LatentVoice")
    assert profile["has_latent"] is True
    assert profile["is_ready"] is True
    assert profile["is_rebuild_required"] is False


def test_export_voice_bundle_fails_when_no_engine(clean_db, voices_root):
    voices_root.mkdir()
    _write_voice_root(voices_root, "NoEngineVoice")
    # Modify profile.json to remove 'engine' field
    (voices_root / "NoEngineVoice" / "Default" / "profile.json").write_text(json.dumps({
        "variant_name": "Default"
    }))
    (voices_root / "NoEngineVoice" / "Angry" / "profile.json").write_text(json.dumps({
        "variant_name": "Angry"
    }))

    from app.domain.voices.bundles import VoiceBundleError, export_voice_bundle
    with patch("app.engines.voice_engines.get_default_profile_engine", return_value=""), \
         patch("app.api.routers.analysis.state.get_settings", return_value={}):
        with pytest.raises(VoiceBundleError) as exc_info:
            export_voice_bundle(voices_root, "NoEngineVoice")
        assert "no tts engine configured" in str(exc_info.value).lower()


def test_tag_export_import_round_trip_preserves_attributes(clean_db, voices_root, client):
    """Tag a voice through the API, export the bundle, import it, compare the tags."""
    voices_root.mkdir()
    _write_voice_root(voices_root)
    attributes = {
        "class": "human",
        "gender": "feminine",
        "age": "adult",
        "tone": ["warm"],
        "accent": "us-general",
    }
    tagged = client.patch("/api/voices/dracula/metadata", json={"attributes": attributes, "tags": ["gothic"]})
    assert tagged.status_code == 200, tagged.text

    export_response = client.get("/api/voices/Dracula/bundle/download")
    assert export_response.status_code == 200
    imported = client.post(
        "/api/voices/bundle/import",
        files={"file": ("dracula.voice.zip", io.BytesIO(export_response.content), "application/zip")},
    )
    assert imported.status_code == 200, imported.text
    copy_name = imported.json()["voice_name"]
    assert copy_name != "Dracula"

    original = json.loads((voices_root / "Dracula" / "voice.json").read_text())
    copy = json.loads((voices_root / copy_name / "voice.json").read_text())
    assert copy["attributes"] == original["attributes"]
    for key, value in attributes.items():
        assert copy["attributes"][key] == value
    assert copy["tags"] == original["tags"] == ["gothic"]


def _make_studio_voice(root: Path, name: str = "New Voice", **extra) -> Path:
    """A voice as Studio itself stores it: none of the distribution fields."""
    voice_root = root / name
    (voice_root / "Default").mkdir(parents=True)
    (voice_root / "voice.json").write_text(json.dumps(
        {"version": 2, "name": name, "default_variant": "Default", "id": "0512d48c-6ae7-47a9-9d11-2dd84b2fe8e7", **extra}
    ))
    (voice_root / "Default" / "profile.json").write_text(json.dumps({"variant_name": "Default", "engine": "xtts"}))
    (voice_root / "Default" / "sample.mp3").write_bytes(b"mp3")
    return voice_root


_TAGS = {"attributes": {"class": "human", "gender": "feminine", "age": "adult"}, "languages": ["en-US"]}


def test_voice_made_in_studio_exports_and_imports(clean_db, voices_root, client):
    voice_root = _make_studio_voice(voices_root, **_TAGS)
    (voice_root / "Bright").mkdir()
    (voice_root / "Bright" / "profile.json").write_text(json.dumps({"variant_name": "Bright", "engine": "xtts"}))
    (voice_root / "Bright" / "sample.mp3").write_bytes(b"mp3")
    (voice_root / "icon.png").write_bytes(b"icon-bytes")

    exported = client.get("/api/voices/New Voice/bundle/download")
    assert exported.status_code == 200, exported.text
    with zipfile.ZipFile(io.BytesIO(exported.content)) as zf:
        manifest = json.loads(zf.read("voice.json"))
        assert zf.read("icon.png") == b"icon-bytes"
        for sample in manifest["samples"]:
            assert sample["path"] in zf.namelist()
    assert manifest["samples"][0] == {"path": "Default/sample.mp3", "primary": True}

    imported = client.post(
        "/api/voices/bundle/import",
        files={"file": ("v.voice.zip", io.BytesIO(exported.content), "application/zip")},
    )
    assert imported.status_code == 200, imported.text
    copy_root = voices_root / imported.json()["voice_name"]
    copy = json.loads((copy_root / "voice.json").read_text())
    assert copy["attributes"] == _TAGS["attributes"]
    assert (copy_root / "icon.png").read_bytes() == b"icon-bytes"
    assert copy["id"] != "0512d48c-6ae7-47a9-9d11-2dd84b2fe8e7"


def test_import_keeps_the_voice_id_when_it_is_free(clean_db, voices_root, client):
    voice_root = _make_studio_voice(voices_root, **_TAGS)
    exported = client.get("/api/voices/New Voice/bundle/download")
    voice_root.rename(voices_root.parent / "moved-away")
    imported = client.post(
        "/api/voices/bundle/import",
        files={"file": ("v.voice.zip", io.BytesIO(exported.content), "application/zip")},
    )
    copy = json.loads((voices_root / imported.json()["voice_name"] / "voice.json").read_text())
    assert copy["id"] == "0512d48c-6ae7-47a9-9d11-2dd84b2fe8e7"


def test_export_says_which_details_are_missing(clean_db, voices_root, client):
    _make_studio_voice(voices_root, attributes={"class": "human"})
    response = client.get("/api/voices/New Voice/bundle/download")
    assert response.status_code == 400
    assert response.json()["message"] == "Fill in Gender, Age and Language under About, then export this voice."


def test_export_without_a_sample_says_to_build_it(clean_db, voices_root, client):
    voice_root = _make_studio_voice(voices_root, **_TAGS)
    (voice_root / "Default" / "sample.mp3").unlink()
    response = client.get("/api/voices/New Voice/bundle/download")
    assert response.status_code == 400
    assert response.json()["message"] == "This voice has no sample yet. Build it, then export it."


def test_imported_voice_without_an_icon_claims_none(clean_db, voices_root, client):
    _make_studio_voice(voices_root, **_TAGS)
    exported = client.get("/api/voices/New Voice/bundle/download")
    imported = client.post(
        "/api/voices/bundle/import",
        files={"file": ("v.voice.zip", io.BytesIO(exported.content), "application/zip")},
    )
    copy = json.loads((voices_root / imported.json()["voice_name"] / "voice.json").read_text())
    assert "image" not in copy


def test_export_ignores_a_stored_sample_whose_file_is_gone(clean_db, voices_root, client):
    voice_root = _make_studio_voice(voices_root, samples=[{"path": "Default/sample.mp3", "primary": True}], **_TAGS)
    (voice_root / "Default" / "sample.mp3").unlink()
    response = client.get("/api/voices/New Voice/bundle/download")
    assert response.status_code == 400
    assert response.json()["message"] == "This voice has no sample yet. Build it, then export it."
