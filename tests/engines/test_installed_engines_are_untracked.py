"""Engines installed from the Engines page land in ``tts_engines/`` and must stay out of git.

Only the bundled engines are tracked; Voxtral and ElevenLabs install from their own repos.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def _ignored(*paths: str) -> set[str]:
    done = subprocess.run(
        ["git", "check-ignore", "--no-index", *paths],
        cwd=REPO_ROOT, capture_output=True, text=True, timeout=30, check=False,
    )
    assert done.returncode in (0, 1), done.stderr
    return set(done.stdout.split())


def test_installed_engines_and_staged_dirs_are_ignored():
    installed = [
        f"tts_engines/{engine}/{rel}"
        for engine in ("tts_voxtral", "tts_elevenlabs", "tts_somethingnew")
        for rel in ("manifest.json", "plugin/server/engine.py")
    ]
    staged = "tts_engines/.preview_0123/manifest.json"
    assert _ignored(*installed, staged) == {*installed, staged}


def test_every_tracked_engine_file_is_still_unignored():
    tracked = subprocess.run(
        ["git", "ls-files", "tts_engines"], cwd=REPO_ROOT, capture_output=True, text=True, timeout=30, check=True
    ).stdout.split()
    assert tracked, "no tracked engine files found"
    assert _ignored(*tracked) == set()
