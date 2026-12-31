"""scripts/check_registry_pins.py fails on every way a registry pin can disagree with its manifest.

The network is the boundary: a fake fetcher stands in for raw.githubusercontent.com.
"""

from __future__ import annotations

import importlib.util
import json
import io
import sys
import urllib.error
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


def _check(path, fetch, on_branch=lambda owner, repo, commit: True):
    return pins.check_registry(path, fetch, on_branch)


def _fetcher(manifest):
    calls = []

    def fetch(owner, repo, commit):
        calls.append((owner, repo, commit))
        return manifest

    fetch.calls = calls
    return fetch


def test_matching_pin_passes_and_reads_the_pinned_commit(tmp_path):
    fetch = _fetcher(_manifest())
    assert _check(_registry(tmp_path), fetch) == []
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
    errors = _check(_registry(tmp_path), _fetcher(manifest))
    assert len(errors) >= 1
    assert any(error.startswith("tts_demo:") and field in error for error in errors)


def test_missing_commit_or_manifest_fails(tmp_path):
    errors = _check(_registry(tmp_path), _fetcher(None))
    assert errors == [f"tts_demo: no manifest.json at senigami/studio-tts-demo@{COMMIT} (missing commit or file)"]


def test_git_url_compares_the_repository_not_the_spelling(tmp_path):
    manifest = _manifest(distribution={"git_url": "https://github.com/Senigami/studio-tts-demo", "official": True})
    assert _check(_registry(tmp_path), _fetcher(manifest)) == []


def test_main_exits_nonzero_on_a_mismatch(tmp_path, capsys):
    assert pins.main(["--registry", str(_registry(tmp_path))], _fetcher(_manifest(version="9.9.9")), lambda o, r, c: True) == 1
    assert "FAIL tts_demo: version" in capsys.readouterr().out


def _opener(*outcomes):
    calls = []

    def open_url(request, timeout):
        calls.append(request.full_url)
        outcome = outcomes[len(calls) - 1]
        if isinstance(outcome, Exception):
            raise outcome
        return io.BytesIO(json.dumps(outcome).encode())

    open_url.calls = calls
    return open_url


def _http_error(code):
    return urllib.error.HTTPError("u", code, "x", {}, None)


def test_fetch_retries_rate_limits_and_dropped_connections():
    opener = _opener(_http_error(429), urllib.error.URLError("reset"), {"engine_id": "demo"})
    assert pins.fetch_manifest("o", "r", COMMIT, opener=opener, sleep=lambda s: None) == {"engine_id": "demo"}
    assert len(opener.calls) == 3


def test_fetch_gives_up_after_the_last_attempt():
    opener = _opener(_http_error(503), _http_error(503), _http_error(503))
    with pytest.raises(urllib.error.HTTPError):
        pins.fetch_manifest("o", "r", COMMIT, opener=opener, sleep=lambda s: None)
    assert len(opener.calls) == 3


def test_fetch_treats_404_as_missing_without_retrying():
    opener = _opener(_http_error(404))
    assert pins.fetch_manifest("o", "r", COMMIT, opener=opener, sleep=lambda s: None) is None
    assert len(opener.calls) == 1


def test_pin_off_the_default_branch_fails(tmp_path):
    errors = _check(_registry(tmp_path), _fetcher(_manifest()), lambda owner, repo, commit: False)
    assert errors == [f"tts_demo: commit {COMMIT} is not on senigami/studio-tts-demo's default branch, so an install cannot fetch it"]


@pytest.mark.parametrize(("status", "expected"), [("identical", True), ("behind", True), ("ahead", False), ("diverged", False)])
def test_default_branch_check_reads_the_compare_status(status, expected):
    opener = _opener({"default_branch": "main"}, {"status": status})
    assert pins.pin_on_default_branch("o", "r", COMMIT, opener=opener, sleep=lambda s: None) is expected
    assert opener.calls == ["https://api.github.com/repos/o/r", f"https://api.github.com/repos/o/r/compare/main...{COMMIT}"]


def test_default_branch_check_fails_for_an_unknown_commit():
    opener = _opener({"default_branch": "main"}, _http_error(404))
    assert pins.pin_on_default_branch("o", "r", COMMIT, opener=opener, sleep=lambda s: None) is False
