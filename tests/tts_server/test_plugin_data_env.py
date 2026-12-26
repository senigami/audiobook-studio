"""#648 / doc 02 section 4.5: the host hands every engine its own STUDIO_PLUGIN_DATA_DIR."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

from app.tts_server import settings_store
from studio_plugin_sdk.context import StudioPluginContext


@pytest.fixture
def root(tmp_path):
    with patch("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data"):
        yield tmp_path / "plugin_data"


def test_dir_is_plugin_data_slash_engine_id(root):
    assert settings_store.plugin_data_dir("xtts") == root.resolve() / "xtts"


@pytest.mark.parametrize("bad", ["../x", "a/b", "/abs", ""])
def test_dir_rejects_traversal(root, bad):
    with pytest.raises(ValueError):
        settings_store.plugin_data_dir(bad)


def test_env_sets_the_variable_creates_the_dir_and_keeps_the_rest(root):
    env = settings_store.engine_subprocess_env("xtts", {"KEEP": "1"})
    assert env["STUDIO_PLUGIN_DATA_DIR"] == str(root.resolve() / "xtts")
    assert env["KEEP"] == "1"
    assert (root / "xtts").is_dir()


def test_each_engine_gets_its_own_value(root):
    a = StudioPluginContext("alpha").subprocess_env({})
    b = StudioPluginContext("beta").subprocess_env({})
    assert Path(a["STUDIO_PLUGIN_DATA_DIR"]).name == "alpha"
    assert Path(b["STUDIO_PLUGIN_DATA_DIR"]).name == "beta"


def test_a_real_child_process_sees_the_variable(root):
    env = StudioPluginContext("xtts").subprocess_env()
    out = subprocess.run(
        [sys.executable, "-c", "import os;print(os.environ['STUDIO_PLUGIN_DATA_DIR'])"],
        env=env, capture_output=True, text=True, check=True,
    ).stdout.strip()
    assert out == str(root.resolve() / "xtts")


def test_ctx_plugin_data_dir_is_the_same_path(root):
    ctx = StudioPluginContext("xtts")
    assert Path(ctx.get_plugin_data_dir()) == root.resolve() / "xtts"


def test_a_symlinked_engine_folder_is_followed_not_rejected(root, tmp_path):
    other_drive = tmp_path / "elsewhere"
    other_drive.mkdir()
    root.mkdir()
    (root / "xtts").symlink_to(other_drive, target_is_directory=True)
    assert settings_store.plugin_data_dir("xtts") == root / "xtts"
    env = StudioPluginContext("xtts").subprocess_env({})
    assert env["STUDIO_PLUGIN_DATA_DIR"] == str(root / "xtts")
