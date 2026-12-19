"""Engines installed from the Engines page land in ``tts_engines/`` and must stay out of git.

Only the bundled engines are tracked; Voxtral and ElevenLabs install from their own repos.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


def _ignored(*paths: str) -> set[str]:
    done = subprocess.run(
        ["git", "check-ignore", "--no-index", *paths],
        cwd=REPO_ROOT, capture_output=True, text=True, timeout=30, check=False,
    )
    assert done.returncode in (0, 1), done.stderr
    return set(done.stdout.split())


@pytest.mark.parametrize("engine", ["tts_voxtral", "tts_elevenlabs", "tts_somethingnew"])
def test_an_installed_engine_is_ignored(engine: str):
    files = [f"tts_engines/{engine}/manifest.json", f"tts_engines/{engine}/plugin/server/engine.py"]
    assert _ignored(*files) == set(files)


def test_a_staged_install_directory_is_ignored():
    assert _ignored("tts_engines/.preview_0123/manifest.json")


@pytest.mark.parametrize("path", ["tts_engines/__init__.py", "tts_engines/tts_xtts/manifest.json", "tts_engines/tts_mixed/engine.py"])
def test_the_bundled_engines_stay_tracked(path: str):
    assert _ignored(path) == set()


def test_every_tracked_engine_file_is_still_unignored():
    tracked = subprocess.run(
        ["git", "ls-files", "tts_engines"], cwd=REPO_ROOT, capture_output=True, text=True, timeout=30, check=True
    ).stdout.split()
    assert tracked, "no tracked engine files found"
    assert _ignored(*tracked) == set()
