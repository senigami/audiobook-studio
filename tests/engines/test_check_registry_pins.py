"""scripts/check_registry_pins.py fails on every way a registry pin can disagree with its manifest.

The network is the boundary: a fake fetcher stands in for raw.githubusercontent.com.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).parents[2]
COMMIT = "a" * 40
REPO_URL = "https://github.com/senigami/studio-tts-demo.git"


def _load_script():
    spec = importlib.util.spec_from_file_location("check_registry_pins", REPO_ROOT / "scripts" / "check_registry_pins.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


pins = _load_script()


def _registry(tmp_path: Path) -> Path:
    path = tmp_path / "official_registry.json"
    path.write_text(json.dumps({
        "registry_version": "1.0",
        "plugins": [{
            "id": "tts_demo", "name": "Demo", "summary": "A demo.", "trust_level": "official",
            "repo_url": REPO_URL, "commit": COMMIT, "version": "1.2.3",
        }],
    }))
    return path


def _manifest(**overrides) -> dict:
    manifest = {
        "engine_id": "demo",
        "version": "1.2.3",
        "distribution": {"git_url": "https://github.com/senigami/studio-tts-demo.git", "official": True},
    }
    manifest.update(overrides)
    return manifest


def _fetcher(manifest):
    calls = []

    def fetch(owner, repo, commit):
        calls.append((owner, repo, commit))
        return manifest

    fetch.calls = calls
    return fetch


def test_matching_pin_passes_and_reads_the_pinned_commit(tmp_path):
    fetch = _fetcher(_manifest())
    assert pins.check_registry(_registry(tmp_path), fetch) == []
    assert fetch.calls == [("senigami", "studio-tts-demo", COMMIT)]


@pytest.mark.parametrize(
    ("manifest", "field"),
    [
        (_manifest(version="1.2.4"), "version"),
        (_manifest(engine_id="other"), "engine_id"),
        (_manifest(distribution={"git_url": "https://github.com/someone/fork.git", "official": True}), "distribution.git_url"),
        (_manifest(distribution={"git_url": REPO_URL, "official": False}), "distribution.official"),
        (_manifest(distribution=None), "distribution.official"),
    ],
)
def test_each_disagreement_fails_naming_the_field(tmp_path, manifest, field):
    errors = pins.check_registry(_registry(tmp_path), _fetcher(manifest))
    assert len(errors) >= 1
    assert any(error.startswith("tts_demo:") and field in error for error in errors)


def test_missing_commit_or_manifest_fails(tmp_path):
    errors = pins.check_registry(_registry(tmp_path), _fetcher(None))
    assert errors == [f"tts_demo: no manifest.json at senigami/studio-tts-demo@{COMMIT} (missing commit or file)"]


def test_git_url_compares_the_repository_not_the_spelling(tmp_path):
    manifest = _manifest(distribution={"git_url": "https://github.com/Senigami/studio-tts-demo", "official": True})
    assert pins.check_registry(_registry(tmp_path), _fetcher(manifest)) == []


def test_main_exits_nonzero_on_a_mismatch(tmp_path, capsys):
    assert pins.main(["--registry", str(_registry(tmp_path))], _fetcher(_manifest(version="9.9.9"))) == 1
    assert "FAIL tts_demo: version" in capsys.readouterr().out
