"""Tests for engine_data_size and delete_engine_data in settings_store and TTS Server routes."""

from __future__ import annotations

import os
from pathlib import Path
from unittest.mock import patch

import pytest

from app.tts_server import settings_store


@pytest.fixture()
def plugin_data_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "plugin_data"
    root.mkdir()
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", root)
    return root


def _write_bytes(path: Path, size: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * size)


class TestSettingsStoreEngineData:
    def test_kept_data_files_constant(self) -> None:
        assert settings_store.KEPT_DATA_FILES == frozenset(
            {"settings.json", "settings.json.bak", "state.json", "state.json.bak"}
        )

    def test_engine_data_size_counts_only_deletable_regular_files(
        self, plugin_data_root: Path, tmp_path: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "settings.json", 100)
        _write_bytes(eng / "settings.json.bak", 50)
        _write_bytes(eng / "state.json", 40)
        _write_bytes(eng / "state.json.bak", 20)
        _write_bytes(eng / "models" / "model.pth", 1024)
        _write_bytes(eng / "latent_cache" / "speaker.pt", 512)

        outside = tmp_path / "outside.bin"
        outside.write_bytes(b"z" * 4096)
        os.symlink(outside, eng / "models" / "linked.bin")

        assert settings_store.engine_data_size("xtts") == 1024 + 512

    def test_engine_data_size_missing_dir_returns_zero(self, plugin_data_root: Path) -> None:
        assert settings_store.engine_data_size("nonexistent") == 0

    def test_engine_data_size_rejects_invalid_engine_id(self) -> None:
        with pytest.raises(ValueError):
            settings_store.engine_data_size("../evil")

    def test_delete_engine_data_keeps_settings_and_state_and_unlinks_symlinks(
        self, plugin_data_root: Path, tmp_path: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "settings.json", 100)
        _write_bytes(eng / "settings.json.bak", 50)
        _write_bytes(eng / "state.json", 40)
        _write_bytes(eng / "state.json.bak", 20)
        _write_bytes(eng / "models" / "model.pth", 1024)
        _write_bytes(eng / "latent_cache" / "speaker.pt", 512)
        _write_bytes(eng / "extra.bin", 256)

        outside = tmp_path / "outside_target"
        outside.mkdir()
        (outside / "important.txt").write_text("keep me", encoding="utf-8")
        os.symlink(outside, eng / "linked_dir")

        result = settings_store.delete_engine_data("xtts")

        assert result == {"deleted_bytes": 1024 + 512 + 256, "errors": []}
        assert (eng / "settings.json").exists()
        assert (eng / "settings.json.bak").exists()
        assert (eng / "state.json").exists()
        assert (eng / "state.json.bak").exists()
        assert not (eng / "models").exists()
        assert not (eng / "latent_cache").exists()
        assert not (eng / "extra.bin").exists()
        assert not (eng / "linked_dir").exists()
        assert not (eng / "linked_dir").is_symlink()
        assert (outside / "important.txt").read_text(encoding="utf-8") == "keep me"

    def test_delete_engine_data_collects_errors_without_raising(
        self, plugin_data_root: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "models" / "model.pth", 100)

        with patch("pathlib.Path.unlink", side_effect=PermissionError("locked")):
            result = settings_store.delete_engine_data("xtts")

        assert result["deleted_bytes"] == 0
        assert len(result["errors"]) >= 1
        assert "locked" in result["errors"][0]

    def test_delete_engine_data_rejects_invalid_engine_id(self) -> None:
        with pytest.raises(ValueError):
            settings_store.delete_engine_data("../evil")

    def test_kept_symlinked_settings_json_is_preserved_and_not_counted(
        self, plugin_data_root: Path, tmp_path: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        eng.mkdir(parents=True, exist_ok=True)
        outside = tmp_path / "shared_settings.json"
        outside.write_text('{"key": "secret"}', encoding="utf-8")
        os.symlink(outside, eng / "settings.json")
        _write_bytes(eng / "models" / "model.pth", 512)

        assert settings_store.engine_data_size("xtts") == 512
        result = settings_store.delete_engine_data("xtts")
        assert result == {"deleted_bytes": 512, "errors": []}
        assert (eng / "settings.json").is_symlink()
        assert outside.exists()


class TestTtsServerEngineDataRoutes:
    @pytest.fixture()
    def client(self, plugin_data_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
        from fastapi.testclient import TestClient

        from app.tts_server import server
        from app.tts_server.plugin_loader import LoadedPlugin

        plugin_dir = tmp_path / "plugins" / "tts_xtts"
        plugin_dir.mkdir(parents=True)
        fake_plugin = LoadedPlugin(
            folder_name="tts_xtts",
            plugin_dir=plugin_dir,
            manifest={"engine_id": "xtts", "display_name": "XTTS", "version": "1.0.0"},
            engine=None,
        )
        monkeypatch.setattr(server, "_plugins", [fake_plugin])
        return TestClient(server.app)

    def test_delete_engine_with_delete_data_true(
        self, client, plugin_data_root: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "settings.json", 100)
        _write_bytes(eng / "state.json", 40)
        _write_bytes(eng / "models" / "model.pth", 1024)
        _write_bytes(eng / "latent_cache" / "speaker.pt", 512)

        resp = client.delete("/engines/xtts?delete_data=true")
        assert resp.status_code == 200
        body = resp.json()
        assert body["ok"] is True
        assert body["data_deleted"] is True
        assert body["data_errors"] == []
        assert (eng / "settings.json").exists()
        assert (eng / "state.json").exists()
        assert not (eng / "models").exists()
        assert not (eng / "latent_cache").exists()

    def test_delete_engine_without_delete_data_keeps_files(
        self, client, plugin_data_root: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "settings.json", 100)
        _write_bytes(eng / "models" / "model.pth", 1024)

        resp = client.delete("/engines/xtts")
        assert resp.status_code == 200
        body = resp.json()
        assert body["ok"] is True
        assert body["data_deleted"] is False
        assert body["data_errors"] == []
        assert (eng / "models" / "model.pth").exists()

    def test_delete_engine_data_error_still_returns_ok(
        self, client, plugin_data_root: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "models" / "model.pth", 1024)

        with patch(
            "app.tts_server.settings_store.delete_engine_data",
            return_value={"deleted_bytes": 0, "errors": ["permission denied"]},
        ):
            resp = client.delete("/engines/xtts?delete_data=true")

        assert resp.status_code == 200
        body = resp.json()
        assert body["ok"] is True
        assert body["data_deleted"] is False
        assert body["data_error_count"] == 1
        assert body["data_errors"] == ["Some downloaded files could not be deleted."]
        assert "permission denied" not in str(body)

    def test_get_engine_data_size_returns_bytes(
        self, client, plugin_data_root: Path, tmp_path: Path
    ) -> None:
        eng = plugin_data_root / "xtts"
        _write_bytes(eng / "settings.json", 100)
        _write_bytes(eng / "models" / "model.pth", 2048)

        outside = tmp_path / "outside.bin"
        outside.write_bytes(b"z" * 4096)
        os.symlink(outside, eng / "models" / "linked.bin")

        resp = client.get("/engines/xtts/data-size")
        assert resp.status_code == 200
        assert resp.json() == {"bytes": 2048}

    def test_get_engine_data_size_rejects_invalid_id(self, client) -> None:
        resp = client.get("/engines/bad!id/data-size")
        assert resp.status_code == 400
        assert resp.json() == {"detail": "Invalid engine id."}
