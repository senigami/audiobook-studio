"""Security tests for the /plugins/import endpoint — zip path traversal."""

import io
import json
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient


def _make_valid_zip(extra_files: dict[str, bytes] | None = None) -> bytes:
    """Build a minimal valid plugin zip in memory."""
    manifest = {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": "testplugin",
        "display_name": "Test Plugin",
        "entry_class": "engine:TestEngine",
        "capabilities": ["synthesis"],
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps(manifest))
        if extra_files:
            for name, data in extra_files.items():
                zf.writestr(name, data)
    return buf.getvalue()


def _make_zip_with_entry(entry_name: str, data: bytes = b"evil") -> bytes:
    """Build a zip containing a single entry with a given (possibly unsafe) name."""
    manifest = {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": "testplugin",
        "display_name": "Test Plugin",
        "entry_class": "engine:TestEngine",
        "capabilities": ["synthesis"],
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps(manifest))
        zf.writestr(entry_name, data)
    return buf.getvalue()


@pytest.fixture()
def tts_client(tmp_path, monkeypatch):
    """Return a TestClient for the TTS server with a temp plugins dir."""
    import app.tts_server.server as server_mod

    monkeypatch.setattr(server_mod, "_plugins_dir", tmp_path)
    # Ensure no stale plugins bleed in
    monkeypatch.setattr(server_mod, "_plugins", [])

    from app.tts_server.server import app

    return TestClient(app), tmp_path


class TestZipInstallPathTraversal:
    """Verify that backslash traversal entries are rejected at import time."""

    def test_backslash_traversal_is_rejected(self, tts_client):
        client, plugins_dir = tts_client
        # Entry name uses backslash to attempt directory traversal
        zip_data = _make_zip_with_entry("..\\evil.txt")
        resp = client.post(
            "/plugins/import",
            files={"file": ("plugin.zip", zip_data, "application/zip")},
        )
        assert resp.status_code == 400, resp.text
        # Nothing should have been written outside the plugins dir
        assert not (plugins_dir.parent / "evil.txt").exists()

    def test_double_dot_posix_traversal_is_rejected(self, tts_client):
        client, plugins_dir = tts_client
        zip_data = _make_zip_with_entry("../evil.txt")
        resp = client.post(
            "/plugins/import",
            files={"file": ("plugin.zip", zip_data, "application/zip")},
        )
        assert resp.status_code == 400, resp.text

    def test_nested_backslash_traversal_is_rejected(self, tts_client):
        client, plugins_dir = tts_client
        # Deeper traversal attempt
        zip_data = _make_zip_with_entry("subdir\\..\\..\\evil.txt")
        resp = client.post(
            "/plugins/import",
            files={"file": ("plugin.zip", zip_data, "application/zip")},
        )
        assert resp.status_code == 400, resp.text

    def test_absolute_path_entry_is_rejected(self, tts_client):
        client, plugins_dir = tts_client
        zip_data = _make_zip_with_entry("/etc/passwd")
        resp = client.post(
            "/plugins/import",
            files={"file": ("plugin.zip", zip_data, "application/zip")},
        )
        assert resp.status_code == 400, resp.text

    def test_staging_dir_cleaned_up_after_rejection(self, tts_client):
        client, plugins_dir = tts_client
        zip_data = _make_zip_with_entry("..\\evil.txt")
        client.post(
            "/plugins/import",
            files={"file": ("plugin.zip", zip_data, "application/zip")},
        )
        # No leftover staging dirs (.import_*) should remain
        leftover = list(plugins_dir.glob(".import_*"))
        assert leftover == [], f"Staging dirs not cleaned up: {leftover}"

    def test_valid_zip_without_conflict_reaches_extraction(self, tts_client, monkeypatch):
        """A well-formed zip should not be rejected by path validation (extraction
        may fail for other reasons in unit context, but must not 400 on path checks)."""
        client, plugins_dir = tts_client
        zip_data = _make_valid_zip({"engine.py": b"class TestEngine: pass"})
        # load_plugins is called after rename; mock it to avoid side-effects
        import app.tts_server.server as server_mod
        monkeypatch.setattr(server_mod, "load_plugins", lambda *a, **kw: None)

        resp = client.post(
            "/plugins/import",
            files={"file": ("plugin.zip", zip_data, "application/zip")},
        )
        # 200 ok (or 409 if somehow the dir already exists, but not 400)
        assert resp.status_code not in (400,), resp.text


@pytest.mark.parametrize("entry", ["C:/notes.txt", "C:notes.txt"])
@pytest.mark.parametrize("action", ["import", "preview"])
def test_plugin_zip_rejects_windows_member_names(tts_client, action, entry):
    client, plugins_dir = tts_client
    response = client.post(
        f"/plugins/{action}", files={"file": ("plugin.zip", _make_zip_with_entry(entry), "application/zip")},
    )
    assert response.status_code == 400
    assert response.json() == {"detail": "Unsafe path in uploaded archive."}
    assert list(plugins_dir.iterdir()) == []


@pytest.mark.parametrize("action", ["import", "preview"])
def test_plugin_zip_accepts_nested_members(tts_client, action):
    client, plugins_dir = tts_client
    response = client.post(
        f"/plugins/{action}",
        files={"file": ("plugin.zip", _make_zip_with_entry("assets/docs/guide.txt", b"guide"), "application/zip")},
    )
    assert response.status_code == 200
    assert [path.read_bytes() for path in plugins_dir.glob("*/assets/docs/guide.txt")] == [b"guide"]


def test_sweep_orphaned_direct_imports(tmp_path):
    from app.tts_server.plugin_staging import sweep_orphaned_staging_dirs

    scratch = tmp_path / (".import_" + "0" * 32)
    preview = tmp_path / (".preview_" + "1" * 32)
    installed = tmp_path / "installed_plugin"
    unrelated = tmp_path / (".import_" + "x" * 32)
    artifact = tmp_path / (".import_" + "2" * 32)
    link = tmp_path / (".import_" + "3" * 32)
    for directory in (scratch, preview, installed, unrelated):
        directory.mkdir()
        (directory / "manifest.json").write_text("manifest")
    artifact.write_text("original")
    link.symlink_to(installed, target_is_directory=True)

    sweep_orphaned_staging_dirs(tmp_path)

    assert set(tmp_path.iterdir()) == {installed, unrelated, artifact, link}
    assert (installed / "manifest.json").read_text() == "manifest"
    assert artifact.read_text() == "original"


def _zip_with_manifest(**overrides) -> bytes:
    manifest = {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": "my_tts",
        "display_name": "My",
        "entry_class": "engine:MyEngine",
        "capabilities": ["synthesis"],
    }
    manifest.update(overrides)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps(manifest))
        zf.writestr("engine.py", "x = 1\n")
    return buf.getvalue()


@pytest.mark.parametrize("endpoint", ["/plugins/import", "/plugins/preview"])
def test_zip_with_underscore_engine_id_is_refused_before_extraction(tts_client, endpoint):
    client, plugins_dir = tts_client
    resp = client.post(endpoint, files={"file": ("p.zip", _zip_with_manifest(), "application/zip")})
    assert resp.status_code == 400
    assert not (plugins_dir / "tts_my_tts").exists()
    assert not [p for p in plugins_dir.iterdir() if p.name.startswith((".import_", ".preview_"))]


@pytest.mark.parametrize("endpoint", ["/plugins/import", "/plugins/preview"])
def test_zip_needing_newer_studio_is_refused_before_extraction(tts_client, endpoint):
    client, plugins_dir = tts_client
    data = _zip_with_manifest(engine_id="goodid", min_studio="99.0.0")
    resp = client.post(endpoint, files={"file": ("p.zip", data, "application/zip")})
    assert resp.status_code == 400
    assert "min_studio" in resp.json()["detail"]
    assert not (plugins_dir / "tts_goodid").exists()
