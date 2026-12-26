"""A pinned install stages exactly the commit the official registry names.

Uses a local repository with two commits (no network). The URL validator stays
strict and is not exercised here; these tests drive the post-validation clone
body the same way ``test_install_flow_e2e`` does.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest
from fastapi import HTTPException

_GIT_ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.invalid",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.invalid",
    "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_CONFIG_SYSTEM": "/dev/null",
    "PATH": "/usr/bin:/bin:/usr/local/bin",
}


def _git(*args: str, cwd: Path) -> str:
    result = subprocess.run(
        ["git", *args], cwd=cwd, check=True, capture_output=True, text=True, timeout=30, env={**_GIT_ENV, "HOME": str(cwd)}
    )
    return result.stdout.strip()


def _manifest(version: str) -> dict:
    return {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": "pindemo",
        "display_name": "Pin Demo",
        "version": version,
        "entry_class": "interface:PinDemoEngine",
        "capabilities": ["synthesis"],
    }


@pytest.fixture(scope="module")
def two_commit_repo(tmp_path_factory):
    """Return (file:// URL, first commit, second commit); the second is HEAD.

    Built once per module: tests only clone from it and never write to it.
    """
    tmp_path = tmp_path_factory.mktemp("pinrepo")
    work = tmp_path / "work"
    work.mkdir()
    (work / "interface.py").write_text("class PinDemoEngine:\n    pass\n", encoding="utf-8")
    _git("init", "-q", "-b", "main", cwd=work)
    (work / "manifest.json").write_text(json.dumps(_manifest("1.0.0")), encoding="utf-8")
    _git("add", "-A", cwd=work)
    _git("commit", "-q", "-m", "first", cwd=work)
    first = _git("rev-parse", "HEAD", cwd=work)
    (work / "manifest.json").write_text(json.dumps(_manifest("2.0.0")), encoding="utf-8")
    _git("commit", "-q", "-am", "second", cwd=work)
    second = _git("rev-parse", "HEAD", cwd=work)
    bare = tmp_path / "pindemo_bare.git"
    _git("clone", "-q", "--bare", str(work), str(bare), cwd=tmp_path)
    return f"file://{bare}", first, second


@pytest.fixture()
def plugins_dir(tmp_path, monkeypatch):
    import app.tts_server.plugin_staging as plugin_staging_mod
    import app.tts_server.server as server_mod

    pdir = tmp_path / "plugins"
    pdir.mkdir()
    monkeypatch.setattr(server_mod, "_plugins_dir", pdir)
    monkeypatch.setattr(server_mod, "_plugins", [])
    monkeypatch.setattr(plugin_staging_mod, "_staging", {})
    return pdir


def test_unpinned_install_follows_the_default_branch_as_before(two_commit_repo, plugins_dir):
    from app.tts_server.plugin_staging import _clone_and_stage

    url, _first, _second = two_commit_repo
    assert _clone_and_stage(url, plugins_dir)["version"] == "2.0.0"


@pytest.mark.parametrize(("which", "version"), [("first", "1.0.0"), ("second", "2.0.0")])
def test_pinned_install_stages_the_pinned_commit_not_the_branch_tip(two_commit_repo, plugins_dir, which, version):
    from app.tts_server.plugin_staging import _clone_and_stage

    url, first, second = two_commit_repo
    pin = first if which == "first" else second
    body = _clone_and_stage(url, plugins_dir, commit=pin)
    assert body["version"] == version
    (staged,) = plugins_dir.glob(".preview_*")
    assert _git("rev-parse", "HEAD", cwd=staged) == pin


@pytest.mark.parametrize("bad", ["0" * 40, "main", "abc123", "A" * 40, "--orphan", "HEAD"])
def test_a_commit_that_is_not_in_the_repo_or_not_a_full_sha_is_refused_and_cleaned_up(two_commit_repo, plugins_dir, bad):
    from app.tts_server.plugin_staging import _clone_and_stage

    url, _first, _second = two_commit_repo
    with pytest.raises(HTTPException) as exc_info:
        _clone_and_stage(url, plugins_dir, commit=bad)
    assert exc_info.value.status_code == 400
    assert not list(plugins_dir.glob(".preview_*"))
    assert not (plugins_dir / "tts_pindemo").exists()


def test_the_public_entry_point_still_validates_the_url_before_pinning(plugins_dir):
    from app.tts_server.plugin_staging import preview_github_repo

    with pytest.raises(HTTPException) as exc_info:
        preview_github_repo(git_url="file:///tmp/x", plugins_dir=plugins_dir, commit="0" * 40)
    assert exc_info.value.status_code == 400


class TestPinTravelsFromRouteToStaging:
    def test_client_sends_the_commit_only_when_pinned(self):
        from unittest.mock import patch

        from app.engines.tts_client import TtsClient

        client = TtsClient("http://127.0.0.1:7862")
        with patch.object(TtsClient, "_post", return_value={}) as post:
            client.preview_github_plugin("https://github.com/o/r.git")
            client.preview_github_plugin("https://github.com/o/r.git", commit="a" * 40)
        assert post.call_args_list[0].kwargs["payload"] == {"git_url": "https://github.com/o/r.git"}
        assert post.call_args_list[1].kwargs["payload"] == {"git_url": "https://github.com/o/r.git", "commit": "a" * 40}

    def test_server_endpoint_hands_the_commit_to_staging(self, plugins_dir, monkeypatch):
        from fastapi.testclient import TestClient

        import app.tts_server.plugin_staging as plugin_staging_mod
        from app.tts_server.server import app

        seen = {}

        def fake_preview(*, git_url, plugins_dir, commit=None):
            seen.update(git_url=git_url, commit=commit)
            return {"ok": True}

        monkeypatch.setattr(plugin_staging_mod, "preview_github_repo", fake_preview)
        client = TestClient(app)
        client.post("/plugins/preview_github", json={"git_url": "https://github.com/o/r.git", "commit": "b" * 40})
        assert seen == {"git_url": "https://github.com/o/r.git", "commit": "b" * 40}
        client.post("/plugins/preview_github", json={"git_url": "https://github.com/o/r.git"})
        assert seen["commit"] is None


def test_pinned_install_ignores_an_inherited_git_dir(two_commit_repo, plugins_dir, tmp_path, monkeypatch):
    """A GIT_DIR inherited from the launching shell must not redirect staging git commands."""
    from app.tts_server.plugin_staging import _clone_and_stage

    other = tmp_path / "other"
    other.mkdir()
    _git("init", "-q", "-b", "main", cwd=other)
    monkeypatch.setenv("GIT_DIR", str(other / ".git"))
    monkeypatch.setenv("GIT_WORK_TREE", str(other))

    url, first, _second = two_commit_repo
    assert _clone_and_stage(url, plugins_dir, commit=first)["version"] == "1.0.0"
