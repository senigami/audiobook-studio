"""settings_store writes are all-or-nothing and a corrupt file is never silently lost."""

from __future__ import annotations

import json
import logging
import os
import stat
import sys
import threading

import pytest

from app.tts_server import settings_store


@pytest.fixture()
def plugin_dir(tmp_path, monkeypatch):
    data = tmp_path / "plugin_data"
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", data)
    d = tmp_path / "tts_demo"
    d.mkdir()
    return d


def _path(plugin_dir):
    return settings_store._runtime_file(plugin_dir, "settings.json")


def test_save_then_load_round_trips_and_leaves_no_temp_files(plugin_dir):
    settings_store.save_settings(plugin_dir, {"api_key": "k", "n": 1})
    assert settings_store.load_settings(plugin_dir) == {"api_key": "k", "n": 1}
    assert [p.name for p in _path(plugin_dir).parent.iterdir()] == ["settings.json"]


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX permission bits")
def test_settings_file_is_owner_only(plugin_dir):
    settings_store.save_settings(plugin_dir, {"api_key": "k"})
    assert stat.S_IMODE(os.stat(_path(plugin_dir)).st_mode) == 0o600


def test_failed_write_keeps_the_previous_file(plugin_dir, monkeypatch):
    settings_store.save_settings(plugin_dir, {"v": 1})

    def boom(*_a, **_k):
        raise OSError("disk full")

    with monkeypatch.context() as scoped:
        scoped.setattr(settings_store.os, "replace", boom)
        with pytest.raises(OSError):
            settings_store.save_settings(plugin_dir, {"v": 2})
    assert json.loads(_path(plugin_dir).read_text()) == {"v": 1}
    assert [p.name for p in _path(plugin_dir).parent.iterdir()] == ["settings.json"]


def test_corrupt_file_keeps_a_bak_copy_and_logs_an_error(plugin_dir, caplog):
    path = _path(plugin_dir)
    path.parent.mkdir(parents=True)
    path.write_text('{"api_key": "secret", ')
    with caplog.at_level(logging.WARNING):
        assert settings_store.load_settings(plugin_dir) == {}
    backup = path.with_name("settings.json.bak")
    assert backup.read_text() == '{"api_key": "secret", '
    assert any(r.levelno >= logging.WARNING and "Corrupt" in r.message for r in caplog.records)


def test_concurrent_writes_leave_valid_json(plugin_dir):
    errors: list[BaseException] = []

    def worker(i: int) -> None:
        try:
            for j in range(25):
                settings_store.save_settings(plugin_dir, {"writer": i, "n": j, "pad": "x" * 2000})
        except BaseException as exc:  # noqa: BLE001
            errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert not errors
    data = json.loads(_path(plugin_dir).read_text())
    assert set(data) == {"writer", "n", "pad"}
