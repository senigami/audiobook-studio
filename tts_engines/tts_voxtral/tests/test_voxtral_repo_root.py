"""This folder is a valid standalone repo root: what a clone of senigami/studio-tts-voxtral needs."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "senigami/studio-tts-voxtral"


def test_root_files_a_clone_needs_exist():
    for name in ("README.md", "LICENSE", ".gitignore", "pyproject.toml", "manifest.json", "requirements.txt", "settings_schema.json"):
        assert (ROOT / name).is_file(), f"{name} missing from the repo root"


def test_manifest_points_at_its_own_repo():
    distribution = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["distribution"]
    assert distribution["repo"] == REPO
    assert distribution["git_url"] == f"https://github.com/{REPO}.git"


def test_pyproject_homepage_and_version_follow_the_manifest():
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    assert project["urls"]["Homepage"] == f"https://github.com/{REPO}"
    assert project["version"] == manifest["version"]


def test_readme_tells_a_user_how_to_install_from_studio_and_how_to_run_the_tests():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert "Engines page" in readme
    assert "STUDIO_SDK_PATH" in readme


def test_no_runtime_file_is_ignored_by_the_repo():
    ignored = (ROOT / ".gitignore").read_text(encoding="utf-8")
    for needed in ("manifest.json", "settings_schema.json", "interface.py", "requirements.txt"):
        assert needed not in ignored


def test_notice_excludes_the_voice_sample_from_the_mit_licence():
    notice = (ROOT / "NOTICE.md").read_text(encoding="utf-8")
    assert "assets/sample.mp3" in notice
    assert "not covered by the MIT" in notice
    assert "all rights reserved" in notice.lower()
    assert (ROOT / "assets" / "sample.mp3").is_file()
    assert "NOTICE.md" in (ROOT / "LICENSE").read_text(encoding="utf-8")
    assert "NOTICE.md" in (ROOT / "README.md").read_text(encoding="utf-8")
