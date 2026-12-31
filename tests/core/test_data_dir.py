"""AUDIOBOOK_STUDIO_DATA_DIR: one variable moves the whole library out of the checkout.

The storage roots are module-level constants read once at import, so each case
loads the modules in a fresh interpreter with a controlled environment and
reads back the paths the app would really use.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# Every variable that can steer a storage path. Cleared for each run so the
# session-wide test overrides in conftest.py do not leak into the child.
_PATH_VARS = (
    "AUDIOBOOK_STUDIO_DATA_DIR",
    "AUDIOBOOK_BASE_DIR",
    "REPORT_DIR",
    "VOICES_DIR",
    "PROJECTS_DIR",
    "LEGACY_COVER_DIR",
    "TRANSIENT_DIR",
    "TRASH_DIR",
    "LOG_DIR",
    "PLUGINS_DIR",
    "PLUGIN_DATA_DIR",
    "DB_PATH",
    "STUDIO_DB_PATH",
    "STATE_FILE",
)

_PROBE = """
import json
from app.core import config
from app.db import core, state_helpers
print(json.dumps({
    "data_dir": None if config.DATA_DIR is None else str(config.DATA_DIR),
    "reports": str(config.REPORT_DIR),
    "voices": str(config.VOICES_DIR),
    "projects": str(config.PROJECTS_DIR),
    "legacy_covers": str(config.LEGACY_COVER_DIR),
    "transient": str(config.TRANSIENT_DIR),
    "trash": str(config.TRASH_DIR),
    "logs": str(config.LOG_DIR),
    "plugin_data": str(config.PLUGIN_DATA_DIR),
    "plugins": str(config.PLUGINS_DIR),
    "frontend_dist": str(config.FRONTEND_DIST),
    "db": str(core.get_db_path()),
    "studio_db": str(core.get_studio_db_path()),
    "state_file": str(state_helpers.STATE_FILE),
}))
"""


def _load_paths(cwd: Path, base_dir: Path, **env_overrides: str) -> dict:
    env = {k: v for k, v in os.environ.items() if k not in _PATH_VARS}
    env["AUDIOBOOK_BASE_DIR"] = str(base_dir)
    env["PYTHONPATH"] = str(REPO_ROOT)
    env.update(env_overrides)
    result = subprocess.run(
        [sys.executable, "-c", _PROBE],
        cwd=cwd,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_unset_keeps_todays_layout(tmp_path):
    base = tmp_path / "checkout"
    paths = _load_paths(tmp_path, base)

    assert paths["data_dir"] is None
    assert paths["reports"] == str(base / "reports")
    assert paths["voices"] == str(base / "voices")
    assert paths["projects"] == str(base / "projects")
    assert paths["legacy_covers"] == str(base / "uploads" / "covers")
    assert paths["transient"] == str(base / "transient")
    assert paths["trash"] == str(base / "trash")
    assert paths["logs"] == str(base / "logs")
    assert paths["plugin_data"] == str(base / "plugin_data")
    assert paths["state_file"] == str(base / "state.json")
    # Databases stay bare filenames, resolved by SQLite against the working
    # directory (run.sh and run.ps1 start uvicorn from the checkout).
    assert paths["db"] == "audiobook_studio.db"
    assert paths["studio_db"] == "studio.db"


def test_empty_value_counts_as_unset(tmp_path):
    base = tmp_path / "checkout"
    paths = _load_paths(tmp_path, base, AUDIOBOOK_STUDIO_DATA_DIR="   ")

    assert paths["data_dir"] is None
    assert paths["projects"] == str(base / "projects")
    assert paths["db"] == "audiobook_studio.db"


def test_data_dir_moves_every_user_data_path(tmp_path):
    base = tmp_path / "checkout"
    data = tmp_path / "library with spaces"
    paths = _load_paths(tmp_path, base, AUDIOBOOK_STUDIO_DATA_DIR=str(data))

    assert paths["data_dir"] == str(data)
    assert paths["reports"] == str(data / "reports")
    assert paths["voices"] == str(data / "voices")
    assert paths["projects"] == str(data / "projects")
    assert paths["legacy_covers"] == str(data / "uploads" / "covers")
    assert paths["transient"] == str(data / "transient")
    assert paths["trash"] == str(data / "trash")
    assert paths["logs"] == str(data / "logs")
    assert paths["plugin_data"] == str(data / "plugin_data")
    assert paths["state_file"] == str(data / "state.json")
    assert paths["db"] == str(data / "audiobook_studio.db")
    assert paths["studio_db"] == str(data / "studio.db")


def test_code_stays_in_the_checkout(tmp_path):
    base = tmp_path / "checkout"
    data = tmp_path / "data"
    paths = _load_paths(tmp_path, base, AUDIOBOOK_STUDIO_DATA_DIR=str(data))

    assert paths["plugins"] == str(base / "tts_engines")
    assert paths["frontend_dist"] == str(base / "frontend" / "dist")


def test_individual_variables_still_win(tmp_path):
    base = tmp_path / "checkout"
    data = tmp_path / "data"
    elsewhere = tmp_path / "elsewhere"
    paths = _load_paths(
        tmp_path,
        base,
        AUDIOBOOK_STUDIO_DATA_DIR=str(data),
        VOICES_DIR=str(elsewhere / "voices"),
        DB_PATH=str(elsewhere / "a.db"),
        STUDIO_DB_PATH=str(elsewhere / "s.db"),
        STATE_FILE=str(elsewhere / "state.json"),
    )

    assert paths["voices"] == str(elsewhere / "voices")
    assert paths["db"] == str(elsewhere / "a.db")
    assert paths["studio_db"] == str(elsewhere / "s.db")
    assert paths["state_file"] == str(elsewhere / "state.json")
    assert paths["projects"] == str(data / "projects")


def test_relative_value_is_pinned_to_the_start_directory(tmp_path):
    base = tmp_path / "checkout"
    start = tmp_path / "launcher"
    start.mkdir()
    paths = _load_paths(start, base, AUDIOBOOK_STUDIO_DATA_DIR="data")

    expected = Path(os.path.realpath(start)) / "data"
    assert Path(os.path.realpath(paths["data_dir"])) == expected
    assert Path(os.path.realpath(paths["db"])) == expected / "audiobook_studio.db"
    assert Path(paths["db"]).is_absolute()


def test_launcher_can_detect_support():
    """The Pinokio launcher moves the library out of the checkout only when the
    app reads AUDIOBOOK_STUDIO_DATA_DIR, and it finds that out by searching
    app/core/config.py for the name. Keep the name in that file."""
    assert "AUDIOBOOK_STUDIO_DATA_DIR" in (REPO_ROOT / "app" / "core" / "config.py").read_text()
