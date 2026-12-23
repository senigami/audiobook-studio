"""The engines that ship in the repo, read from the .gitignore allow-list.

Engines installed from the Engines page land in ``tts_engines/`` too, but are
gitignored, so a test that globs the folder would judge a local install.
"""
from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINES_ROOT = REPO_ROOT / "tts_engines"

_ALLOW_LINE = re.compile(r"^!/?tts_engines/(tts_[a-z][a-z0-9]{1,14})/?$")


def bundled_engine_names() -> list[str]:
    lines = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    return sorted(m.group(1) for line in lines if (m := _ALLOW_LINE.match(line.strip())))


def bundled_engine_dirs() -> list[Path]:
    return [ENGINES_ROOT / name for name in bundled_engine_names()]


def bundled_manifests() -> list[Path]:
    return [d / "manifest.json" for d in bundled_engine_dirs()]
