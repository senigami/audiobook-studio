"""The transient age sweep deletes only old regular files in the two transient output folders.

Ages are set with os.utime, never a sleep. Nothing is mocked except the watchdog boundary.
"""
from __future__ import annotations

import importlib
import os
import shutil
import time
from unittest.mock import patch

import pytest

from app.core import config
from app.storage import transient_sweep
from app.storage.transient_sweep import TRANSIENT_MAX_AGE_SECONDS, sweep_transient_outputs


def _make(path, *, age_seconds: float):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x")
    stamp = time.time() - age_seconds
    os.utime(path, (stamp, stamp))
    return path


OLD = TRANSIENT_MAX_AGE_SECONDS + 3600
NEW = TRANSIENT_MAX_AGE_SECONDS - 3600


def test_age_limit_is_seven_days():
    assert TRANSIENT_MAX_AGE_SECONDS == 7 * 24 * 3600


def test_deletes_old_api_files_and_keeps_newer_ones():
    api = config.TRANSIENT_DIR / "api"
    old = _make(api / "old.wav", age_seconds=OLD)
    new = _make(api / "new.wav", age_seconds=NEW)

    summary = sweep_transient_outputs()

    assert not old.exists()
    assert new.exists()
    assert summary["deleted"] == 1


def test_sweeps_voice_version_previews_per_job_folder():
    root = config.TRANSIENT_DIR / "voice-ab-test"
    old = _make(root / "abtest-old" / "render.wav", age_seconds=OLD)
    new = _make(root / "abtest-new" / "render.wav", age_seconds=NEW)

    sweep_transient_outputs()

    assert not old.exists()
    assert not old.parent.exists(), "an emptied job folder is removed"
    assert new.exists()


def test_ignores_nested_folders_inside_the_api_folder():
    api = config.TRANSIENT_DIR / "api"
    nested = _make(api / "sub" / "deep.wav", age_seconds=OLD)

    sweep_transient_outputs()

    assert nested.exists()


def test_does_not_touch_other_transient_folders():
    other = _make(config.TRANSIENT_DIR / "hf_exports" / "x.zip", age_seconds=OLD)
    loose = _make(config.TRANSIENT_DIR / "render_trace.jsonl", age_seconds=OLD)

    sweep_transient_outputs()

    assert other.exists()
    assert loose.exists()


def test_symlinks_are_neither_followed_nor_deleted(tmp_path):
    api = config.TRANSIENT_DIR / "api"
    api.mkdir(parents=True, exist_ok=True)
    outside_file = _make(tmp_path / "outside" / "precious.wav", age_seconds=OLD)
    outside_dir = tmp_path / "outside_dir"
    inside_outside = _make(outside_dir / "keep.wav", age_seconds=OLD)
    file_link = api / "link.wav"
    dir_link = api / "dirlink"
    file_link.symlink_to(outside_file)
    dir_link.symlink_to(outside_dir, target_is_directory=True)
    preview_root = config.TRANSIENT_DIR / "voice-ab-test"
    preview_root.mkdir(parents=True, exist_ok=True)
    (preview_root / "joblink").symlink_to(outside_dir, target_is_directory=True)

    sweep_transient_outputs()

    assert outside_file.exists()
    assert inside_outside.exists()
    assert file_link.is_symlink()
    assert dir_link.is_symlink()
    assert (preview_root / "joblink").is_symlink()


def test_a_symlinked_sweep_root_is_left_alone(tmp_path):
    broad = tmp_path / "broad"
    precious = _make(broad / "old.wav", age_seconds=OLD)
    job = _make(broad / "job" / "render.wav", age_seconds=OLD)
    config.TRANSIENT_DIR.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(config.TRANSIENT_DIR / "api", ignore_errors=True)
    shutil.rmtree(config.TRANSIENT_DIR / "voice-ab-test", ignore_errors=True)
    (config.TRANSIENT_DIR / "api").symlink_to(broad, target_is_directory=True)
    (config.TRANSIENT_DIR / "voice-ab-test").symlink_to(broad, target_is_directory=True)

    try:
        sweep_transient_outputs()
        assert precious.exists()
        assert job.exists()
    finally:
        (config.TRANSIENT_DIR / "api").unlink()
        (config.TRANSIENT_DIR / "voice-ab-test").unlink()


def test_missing_folders_are_fine():
    assert sweep_transient_outputs()["deleted"] == 0


def test_import_and_reload_do_not_sweep():
    old = _make(config.TRANSIENT_DIR / "api" / "old.wav", age_seconds=OLD)

    importlib.reload(transient_sweep)
    import app.core.boot as boot
    importlib.reload(boot)

    assert old.exists()


def test_boot_runs_the_sweep():
    import app.core.boot as boot

    old = _make(config.TRANSIENT_DIR / "api" / "old.wav", age_seconds=OLD)
    boot._booted = False
    with patch("app.engines.watchdog.start_watchdog"):
        boot.boot_studio()

    assert not old.exists()
