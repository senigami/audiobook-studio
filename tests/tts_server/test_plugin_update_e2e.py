"""Updating an installed official engine through the real routes.

No network. As in ``test_official_install_e2e``, git's ``insteadOf`` points the
registry's GitHub URL at a local bare repository, and the downloaded plugin
list is handed to the check by a fake at the download boundary. The engine is
installed at its first reviewed commit, then updated.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

GIT_ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.invalid",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.invalid",
    "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_CONFIG_SYSTEM": "/dev/null",
    "PATH": "/usr/bin:/bin:/usr/local/bin",
}
REPO_URL = "https://github.com/senigami/studio-tts-updfix.git"

ENGINE_SOURCE = """
from studio_plugin_sdk import StudioTTSEngine, TTSResult


class UpdFixEngine(StudioTTSEngine):
    def info(self): return {}
    def check_env(self): return True, "OK"
    def check_request(self, req): return True, "OK"
    def synthesize(self, req): return TTSResult(ok=True, output_path=req.output_path)
    def settings_schema(self): return {}
"""


def _git(*args: str, cwd: Path) -> str:
    done = subprocess.run(
        ["git", *args], cwd=cwd, check=True, capture_output=True, text=True, timeout=30, env={**GIT_ENV, "HOME": str(cwd)}
    )
    return done.stdout.strip()


def _manifest(version: str) -> dict:
    return {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.4",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": "updfix",
        "display_name": "Update Fixture",
        "version": version,
        "entry_class": "engine:UpdFixEngine",
        "capabilities": ["synthesis"],
    }


def _entry(commit: str, version: str, **extra) -> dict:
    return {
        "id": "tts_updfix",
        "name": "Update Fixture",
        "summary": "A fixture engine.",
        "trust_level": "official",
        "repo_url": REPO_URL,
        "commit": commit,
        "version": version,
        **extra,
    }


def _registry(*entries: dict) -> dict:
    return {"registry_version": "1.0", "plugins": list(entries)}


@pytest.fixture()
def installed(tmp_path, monkeypatch):
    """The engine installed at 1.0.0, with commits for a good 1.1.0, a broken 1.2.0 and a 1.3.0 that needs a package."""
    import app.core.config as config_mod
    import app.engines.official_registry as registry_mod
    import app.tts_server.plugin_staging as staging_mod
    import app.tts_server.server as server_mod
    from app.db.state import update_settings
    from app.engines import plugin_updates

    work = tmp_path / "work"
    work.mkdir()
    _git("init", "-q", "-b", "main", cwd=work)
    commits = {}

    def commit(
        version: str, source: str = ENGINE_SOURCE, requirements: str | None = None, **manifest: str
    ) -> None:
        (work / "engine.py").write_text(source, encoding="utf-8")
        (work / "manifest.json").write_text(json.dumps({**_manifest(version), **manifest}), encoding="utf-8")
        if requirements is not None:
            (work / "requirements.txt").write_text(requirements, encoding="utf-8")
        _git("add", "-A", cwd=work)
        _git("commit", "-q", "-m", version, cwd=work)
        commits[version] = _git("rev-parse", "HEAD", cwd=work)

    commit("1.0.0")
    commit("1.1.0")
    commit("1.2.0", source="raise RuntimeError('this version does not import')\n")
    commit("1.3.0", requirements="studio-fixture-package-that-is-not-installed==1.0\n")
    # Same requirements as 1.3.0, but its packages live in an environment of its own.
    commit("1.4.0", dependency_check="external")
    bare_root = tmp_path / "remotes"
    bare_root.mkdir()
    _git("clone", "-q", "--bare", str(work), str(bare_root / "studio-tts-updfix.git"), cwd=tmp_path)
    monkeypatch.setenv("GIT_CONFIG_COUNT", "1")
    monkeypatch.setenv("GIT_CONFIG_KEY_0", f"url.file://{bare_root}/.insteadOf")
    monkeypatch.setenv("GIT_CONFIG_VALUE_0", "https://github.com/senigami/")

    registry_file = tmp_path / "registry.json"
    registry_file.write_text(json.dumps(_registry(_entry(commits["1.0.0"], "1.0.0"))), encoding="utf-8")
    monkeypatch.setattr(registry_mod, "REGISTRY_PATH", registry_file)
    update_settings({plugin_updates.RECORD_KEY: None})

    plugins = tmp_path / "plugins"
    plugins.mkdir()
    monkeypatch.setattr(config_mod, "PLUGINS_DIR", plugins)
    monkeypatch.setattr(config_mod, "PLUGIN_DATA_DIR", tmp_path / "plugin_data")
    monkeypatch.setattr(server_mod, "_plugins_dir", plugins)
    monkeypatch.setattr(server_mod, "_plugins", [])
    monkeypatch.setattr(staging_mod, "_staging", {})

    server = TestClient(server_mod.app)

    def via_server(url, **kwargs):
        return server.post(httpx.URL(url).path, json=kwargs.get("json"))

    monkeypatch.setattr("app.engines.tts_client.httpx.post", via_server)
    monkeypatch.setattr("app.engines.tts_client.httpx.get", lambda url, **kw: server.get(httpx.URL(url).path))
    from app.engines.tts_client import TtsClient

    monkeypatch.setattr(
        "app.engines.bridge_remote.RemoteBridgeHandler._get_tts_client",
        lambda self: TtsClient("http://127.0.0.1:7862"),
    )
    from app.api.web import app as studio_app

    studio = TestClient(studio_app)
    preview = studio.post("/api/engines/preview_github", json={"git_url": REPO_URL})
    assert preview.status_code == 200, preview.text
    assert studio.post(f"/api/engines/confirm/{preview.json()['staging_token']}").status_code == 200

    settings = tmp_path / "plugin_data" / "updfix" / "settings.json"
    settings.parent.mkdir(parents=True, exist_ok=True)
    settings.write_text(json.dumps({"api_key": "kept", "enabled": True}), encoding="utf-8")

    def release(version: str, **extra) -> dict:
        """The reviewed list now names ``version``; returns the update status after Check now."""
        document = _registry(_entry(commits[version], version, **extra))
        monkeypatch.setattr(plugin_updates, "_fetch_remote_registry", lambda: json.dumps(document).encode())
        checked = studio.post("/api/engines/updates/check", json={"force": True})
        assert checked.status_code == 200, checked.text
        assert checked.json()["downloaded"] is True
        return checked.json()

    yield SimpleNamespace(
        studio=studio, server=server, plugins=plugins, folder=plugins / "tts_updfix", commits=commits,
        settings=settings, release=release, server_mod=server_mod,
    )
    update_settings({plugin_updates.RECORD_KEY: None})


def _engine_row(env) -> dict:
    return {row["engine_id"]: row for row in env.server.get("/engines").json()}["updfix"]


def _no_scratch_left(env) -> bool:
    return not [p.name for p in env.plugins.iterdir() if p.name.startswith(".")]


def test_an_update_installs_the_reviewed_commit_and_keeps_settings(installed):
    env = installed
    assert env.studio.get("/api/engines/updates").json()["updates"] == []

    status = env.release("1.1.0", whats_new="Reads performance cues.")

    assert status["updates"] == [{
        "engine_id": "updfix", "name": "Update Fixture", "installed_version": "1.0.0",
        "available_version": "1.1.0", "whats_new": "Reads performance cues.",
    }]
    updated = env.studio.post("/api/engines/updfix/update")
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == "1.1.0"
    assert updated.json()["previous_version"] == "1.0.0"

    assert _git("rev-parse", "HEAD", cwd=env.folder) == env.commits["1.1.0"]
    row = _engine_row(env)
    assert row["version"] == "1.1.0"
    assert row["status"] not in {"not_loaded", "invalid_config"}
    assert row["enabled"] is True
    assert json.loads(env.settings.read_text(encoding="utf-8")) == {"api_key": "kept", "enabled": True}
    assert env.studio.get("/api/engines/updates").json()["updates"] == []
    assert _no_scratch_left(env)
    assert env.studio.post("/api/engines/updfix/update").status_code == 404


def test_a_version_that_does_not_load_is_replaced_by_the_one_you_had(installed):
    env = installed
    env.release("1.2.0")

    failed = env.studio.post("/api/engines/updfix/update")

    assert failed.status_code == 500
    assert failed.json()["message"] == "The update failed, so the version you had was put back."
    assert _git("rev-parse", "HEAD", cwd=env.folder) == env.commits["1.0.0"]
    row = _engine_row(env)
    assert row["version"] == "1.0.0"
    assert row["status"] not in {"not_loaded", "invalid_config"}
    assert json.loads(env.settings.read_text(encoding="utf-8"))["api_key"] == "kept"
    assert _no_scratch_left(env)


def test_an_update_is_refused_while_a_job_runs(installed, monkeypatch):
    env = installed
    env.release("1.1.0")
    monkeypatch.setattr(
        "app.api.routers.engines_plugins.get_jobs", lambda: {"j": SimpleNamespace(status="running")}
    )

    refused = env.studio.post("/api/engines/updfix/update")

    assert refused.status_code == 409
    assert "render is in progress" in refused.json()["message"]
    assert _engine_row(env)["version"] == "1.0.0"


def test_no_work_can_start_on_the_engine_from_the_job_check_until_the_update_ends(installed, monkeypatch):
    from app.api.routers import generation_shared
    from app.engines.bridge import create_voice_bridge
    from app.tts_server import plugin_staging

    env = installed
    env.release("1.1.0")
    seen = {}

    def jobs_at_check():
        # Work queued after this look must already be refused, or the look proves nothing.
        seen["enabled_at_job_check"] = create_voice_bridge().is_engine_enabled("updfix")
        return {}

    real_clone = plugin_staging._clone_and_stage

    def clone(*args, **kwargs):
        refusal = generation_shared._engine_usable_error("updfix")
        seen["during_clone"] = (refusal.status_code, json.loads(refusal.body)["message"])
        return real_clone(*args, **kwargs)

    monkeypatch.setattr("app.api.routers.engines_plugins.get_jobs", jobs_at_check)
    monkeypatch.setattr(plugin_staging, "_clone_and_stage", clone)

    updated = env.studio.post("/api/engines/updfix/update")

    assert updated.status_code == 200, updated.text
    assert seen["enabled_at_job_check"] is False
    assert seen["during_clone"][0] == 409
    assert seen["during_clone"][1].endswith("is being updated. Try again when the update has finished.")
    assert create_voice_bridge().is_engine_updating("updfix") is False


def test_a_refused_update_lets_the_engine_take_work_again(installed, monkeypatch):
    from app.engines.bridge import create_voice_bridge

    env = installed
    env.release("1.1.0")
    monkeypatch.setattr(
        "app.api.routers.engines_plugins.get_jobs", lambda: {"j": SimpleNamespace(status="running")}
    )

    assert env.studio.post("/api/engines/updfix/update").status_code == 409
    assert create_voice_bridge().is_engine_updating("updfix") is False


def test_the_tts_server_refuses_while_it_is_synthesizing(installed, monkeypatch):
    env = installed
    env.release("1.1.0")
    monkeypatch.setattr(env.server_mod, "_active_syntheses", 1)

    refused = env.studio.post("/api/engines/updfix/update")

    assert refused.status_code == 409
    assert refused.json()["message"] == "A render is in progress. Update when it has finished."
    assert _git("rev-parse", "HEAD", cwd=env.folder) == env.commits["1.0.0"]
    assert _no_scratch_left(env)


def test_an_update_that_needs_new_packages_is_refused_and_nothing_changes(installed):
    env = installed
    env.release("1.3.0")

    refused = env.studio.post("/api/engines/updfix/update")

    assert refused.status_code == 409
    assert "needs new packages" in refused.json()["message"]
    assert _git("rev-parse", "HEAD", cwd=env.folder) == env.commits["1.0.0"]
    assert _engine_row(env)["version"] == "1.0.0"
    assert _no_scratch_left(env)


def test_an_engine_with_its_own_environment_updates_without_a_package_check(installed):
    env = installed
    env.release("1.4.0")

    updated = env.studio.post("/api/engines/updfix/update")

    assert updated.status_code == 200, updated.text
    assert _engine_row(env)["version"] == "1.4.0"


def test_a_built_in_engine_is_never_updated_this_way(installed):
    response = installed.server.post(
        "/plugins/update", json={"engine_id": "mixed", "git_url": REPO_URL, "commit": installed.commits["1.1.0"]}
    )
    assert response.status_code == 403


def test_startup_puts_back_an_install_whose_update_was_interrupted(installed):
    from app.tts_server import plugin_staging

    env = installed
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    env.folder.rename(backup)
    (env.folder / "__pycache__").mkdir(parents=True)

    plugin_staging.sweep_orphaned_staging_dirs(env.plugins)

    assert _git("rev-parse", "HEAD", cwd=env.folder) == env.commits["1.0.0"]
    assert not backup.exists()


def test_startup_drops_the_backup_when_the_new_install_is_complete(installed):
    import shutil

    from app.tts_server import plugin_staging

    env = installed
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    shutil.copytree(env.folder, backup)

    plugin_staging.sweep_orphaned_staging_dirs(env.plugins)

    assert (env.folder / "manifest.json").is_file()
    assert not backup.exists()


def test_a_failed_rollback_says_so_and_does_not_keep_the_engine_slot(installed, monkeypatch):
    env = installed
    env.release("1.2.0")
    real_rename = Path.rename

    def rename(self, target):
        if self.name.startswith(".") and Path(target) == env.folder:
            raise OSError("the old version could not be moved back")
        return real_rename(self, target)

    monkeypatch.setattr(Path, "rename", rename)

    failed = env.studio.post("/api/engines/updfix/update")

    assert failed.status_code == 500
    assert failed.json()["message"].startswith("The update failed and the version you had could not be put back.")
    assert env.server_mod._update_slots == {}


def test_the_app_passes_on_exactly_the_servers_update_messages():
    from app.api.routers import engines_plugins
    from app.tts_server import plugin_staging

    assert engines_plugins._UPDATE_SERVER_MESSAGES == {
        plugin_staging.UPDATE_BUSY_DETAIL,
        plugin_staging.UPDATE_FAILED_DETAIL,
        plugin_staging.UPDATE_NOT_RESTORED_DETAIL,
        plugin_staging.UPDATE_NEEDS_PACKAGES_DETAIL,
    }


def _is_untouched(env) -> None:
    assert _git("rev-parse", "HEAD", cwd=env.folder) == env.commits["1.0.0"]
    row = _engine_row(env)
    assert row["version"] == "1.0.0"
    assert row["status"] not in {"not_loaded", "invalid_config"}
    assert not (env.folder / ".studio_unverified").exists()
    assert env.server_mod._update_slots == {}
    assert _no_scratch_left(env)


@pytest.mark.parametrize("step", [
    "mark", "move-old-aside", "move-new-in", "load", "unmark",
])
def test_an_error_at_any_step_leaves_the_old_version_loaded_and_listed(installed, monkeypatch, step):
    from app.tts_server import plugin_staging

    env = installed
    env.release("1.1.0")
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    fired = []

    def fail_once(owner, name, matches):
        real = getattr(owner, name)

        def faked(*args, **kwargs):
            if not fired and matches(*args):
                fired.append(step)
                raise OSError(f"injected at {step}")
            return real(*args, **kwargs)

        monkeypatch.setattr(owner, name, faked)

    if step == "mark":
        fail_once(Path, "write_text", lambda self, *_: self.name == ".studio_unverified")
    elif step == "move-old-aside":
        fail_once(Path, "rename", lambda self, target: Path(target) == backup)
    elif step == "move-new-in":
        fail_once(Path, "rename", lambda self, target: self.name.startswith(".preview_"))
    elif step == "load":
        fail_once(plugin_staging, "_load_one", lambda *_: True)
    else:
        fail_once(Path, "unlink", lambda self, *_: self.name == ".studio_unverified")

    failed = env.studio.post("/api/engines/updfix/update")

    assert fired == [step]
    assert failed.status_code == 500
    assert failed.json()["message"] == "The update failed, so the version you had was put back."
    _is_untouched(env)


def test_startup_puts_the_backup_back_over_an_install_that_never_loaded(installed):
    import shutil

    from app.tts_server import plugin_staging

    env = installed
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    env.folder.rename(backup)
    shutil.copytree(backup, env.folder)
    (env.folder / "engine.py").write_text("raise RuntimeError('never loaded')\n", encoding="utf-8")
    (env.folder / ".studio_unverified").write_text("", encoding="utf-8")

    plugin_staging.settle_interrupted_updates(env.plugins)
    env.server_mod.load_plugins(env.plugins)

    assert not backup.exists()
    _is_untouched(env)


def test_an_update_is_refused_while_the_backup_is_the_only_good_copy(installed):
    import shutil

    from app.tts_server import plugin_staging

    env = installed
    env.release("1.1.0")
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    shutil.copytree(env.folder, backup)
    (env.folder / ".studio_unverified").write_text("", encoding="utf-8")

    refused = env.studio.post("/api/engines/updfix/update")

    assert refused.status_code == 500
    assert "could not be put back" in refused.json()["message"]
    assert (backup / "manifest.json").is_file()


def test_the_server_settles_an_interrupted_update_before_loading_plugins(installed, monkeypatch):
    import shutil
    import signal
    import sys

    import uvicorn

    import tts_server
    from app.tts_server import plugin_staging

    env = installed
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    env.folder.rename(backup)
    shutil.copytree(backup, env.folder)
    (env.folder / "manifest.json").write_text(json.dumps(_manifest("9.9.9")), encoding="utf-8")
    (env.folder / ".studio_unverified").write_text("", encoding="utf-8")
    monkeypatch.setattr(uvicorn, "run", lambda *a, **k: None)
    monkeypatch.setattr(signal, "signal", lambda *a: None)
    monkeypatch.setattr(sys, "argv", ["tts_server.py", "--plugins-dir", str(env.plugins)])
    monkeypatch.setattr(env.server_mod, "set_auth_token", lambda token: None)
    monkeypatch.setattr(env.server_mod, "set_ready_port", lambda port: None)
    monkeypatch.setattr(tts_server, "read_startup_token", lambda *a: "token")

    tts_server.main()

    assert _engine_row(env)["version"] == "1.0.0"


@pytest.mark.parametrize("staged", ["1.0.0", "1.3.0"])
def test_a_staged_version_that_is_not_the_promised_newer_one_is_refused(installed, staged):
    env = installed
    # The list promises 1.1.0 but names a commit holding something else.
    commit = env.commits[staged]
    refused = env.server.post("/plugins/update", json={
        "engine_id": "updfix", "git_url": REPO_URL, "commit": commit, "version": "1.1.0",
    })

    assert refused.status_code == 409
    assert "promised newer version" in refused.json()["detail"]
    _is_untouched(env)


class _Killed(BaseException):
    """Stands in for the process dying: no ``except Exception`` sees it, and nothing later runs."""


def _kill_at(monkeypatch, step: int):
    """Count file operations once armed; the ``step``-th and every later one never happens."""
    import os

    state = {"armed": False, "count": 0, "killed": False}
    for name in ("rename", "unlink", "rmdir"):
        def faked(*args, _real=getattr(os, name), **kwargs):
            if state["armed"]:
                state["count"] += 1
                if state["count"] >= step:
                    state["killed"] = True
                    raise _Killed()
            return _real(*args, **kwargs)

        monkeypatch.setattr(os, name, faked)
    return state


def _next_start(env) -> None:
    from app.tts_server import plugin_staging

    env.server_mod._update_slots.clear()
    plugin_staging.sweep_orphaned_staging_dirs(env.plugins)
    env.server_mod.load_plugins(env.plugins)


def test_a_kill_at_any_file_step_of_a_rollback_leaves_a_working_engine(installed, monkeypatch):
    from app.tts_server import plugin_staging

    env = installed
    env.release("1.2.0")
    real_load = plugin_staging._load_one
    for step in range(1, 500):
        with monkeypatch.context() as patched:
            state = _kill_at(patched, step)

            def load(*args, **kwargs):
                loaded = real_load(*args, **kwargs)
                state["armed"] = True  # the new version failed; what follows is the rollback
                return loaded

            patched.setattr(plugin_staging, "_load_one", load)
            try:
                plugin_staging.update_installed_plugin(
                    engine_id="updfix", git_url=REPO_URL, commit=env.commits["1.2.0"], plugins_dir=env.plugins
                )
            except (_Killed, plugin_staging.HTTPException):
                pass
        _next_start(env)
        _is_untouched(env)
        if not state["killed"]:
            break
    assert step > 2 and not state["killed"]


def test_a_kill_at_any_file_step_of_startup_recovery_leaves_a_working_engine(installed, monkeypatch):
    import shutil

    from app.tts_server import plugin_staging

    env = installed
    for step in range(1, 500):
        backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
        env.folder.rename(backup)
        shutil.copytree(backup, env.folder)
        (env.folder / "engine.py").write_text("raise RuntimeError('never loaded')\n", encoding="utf-8")
        (env.folder / ".studio_unverified").write_text("", encoding="utf-8")
        with monkeypatch.context() as patched:
            state = _kill_at(patched, step)
            state["armed"] = True
            try:
                plugin_staging.sweep_orphaned_staging_dirs(env.plugins)
            except _Killed:
                pass
        _next_start(env)
        _is_untouched(env)
        if not state["killed"]:
            break
    assert step > 2 and not state["killed"]


def test_a_linked_backup_is_unlinked_and_never_deleted_through(installed):
    from app.tts_server import plugin_staging

    env = installed
    elsewhere = env.plugins / "kept_elsewhere"
    elsewhere.mkdir()
    (elsewhere / "precious.txt").write_text("keep", encoding="utf-8")
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"

    backup.symlink_to(elsewhere, target_is_directory=True)
    plugin_staging.settle_interrupted_updates(env.plugins)
    assert not backup.is_symlink()

    env.release("1.1.0")
    backup.symlink_to(elsewhere, target_is_directory=True)
    assert env.studio.post("/api/engines/updfix/update").status_code == 200

    assert not backup.is_symlink()
    assert (elsewhere / "precious.txt").read_text(encoding="utf-8") == "keep"


def _refuse_read_only(monkeypatch, refuses=None):
    """Make unlink and rmdir refuse a read-only entry, as Windows does."""
    import os
    import stat

    for name in ("unlink", "rmdir"):
        def faked(path, *, dir_fd=None, _real=getattr(os, name)):
            mode = os.stat(path, dir_fd=dir_fd, follow_symlinks=False).st_mode
            if not mode & stat.S_IWRITE or (refuses and refuses(path)):
                raise PermissionError(13, "Access is denied", str(path))
            _real(path, dir_fd=dir_fd)

        monkeypatch.setattr(os, name, faked)


def _add_read_only_file(folder: Path, name: str = "object") -> None:
    (folder / "objects").mkdir(exist_ok=True)
    (folder / "objects" / name).write_text("x", encoding="utf-8")
    (folder / "objects" / name).chmod(0o444)


def test_read_only_files_do_not_stop_an_update_or_an_uninstall(installed, monkeypatch):
    env = installed
    env.release("1.1.0")
    _add_read_only_file(env.folder)
    _refuse_read_only(monkeypatch)

    assert env.studio.post("/api/engines/updfix/update").status_code == 200
    assert _no_scratch_left(env)

    _add_read_only_file(env.folder)
    assert env.server.delete("/engines/updfix").status_code == 200
    assert not env.folder.exists()


def test_startup_deletes_leftovers_that_hold_read_only_files(installed, monkeypatch):
    from app.tts_server import plugin_staging

    env = installed
    for name in (".preview_left", f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"):
        (env.plugins / name).mkdir()
        _add_read_only_file(env.plugins / name)
    _refuse_read_only(monkeypatch)

    plugin_staging.sweep_orphaned_staging_dirs(env.plugins)

    assert _no_scratch_left(env)


def test_a_backup_that_cannot_be_deleted_does_not_stop_later_updates(installed, monkeypatch):
    from app.tts_server import plugin_staging

    env = installed
    env.release("1.1.0")
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    backup.mkdir()
    (backup / "locked").write_text("x", encoding="utf-8")
    _refuse_read_only(monkeypatch, refuses=lambda path: Path(path).name == "locked")

    assert env.studio.post("/api/engines/updfix/update").status_code == 200

    assert not backup.exists()
    assert [p.name.startswith(".preview_") for p in env.plugins.glob(".*")] == [True]


def test_deleting_a_folder_never_changes_permissions_outside_it(tmp_path, monkeypatch):
    import os
    import stat

    from app.tts_server import plugin_staging

    outside = tmp_path / "outside"
    outside.write_text("keep", encoding="utf-8")
    outside.chmod(0o444)
    doomed = tmp_path / "doomed"
    doomed.mkdir()
    (doomed / "link").symlink_to(outside)
    real_unlink = os.unlink
    refused = []

    def refuse_the_link_once(path, *, dir_fd=None):
        if not refused:
            refused.append(path)
            raise PermissionError(13, "Access is denied", str(path))
        real_unlink(path, dir_fd=dir_fd)

    monkeypatch.setattr(os, "unlink", refuse_the_link_once)

    plugin_staging.delete_tree(doomed)

    assert refused and not doomed.exists()
    assert stat.S_IMODE(outside.stat().st_mode) == 0o444


@pytest.mark.parametrize("target", ["missing", "leftover", "unverified"])
def test_a_partial_backup_is_never_put_in_place_and_is_deleted(installed, target):
    import shutil

    from app.tts_server import plugin_staging

    env = installed
    backup = env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix"
    backup.mkdir()
    (backup / "engine.py").write_text("half", encoding="utf-8")
    if target == "unverified":
        (env.folder / ".studio_unverified").write_text("", encoding="utf-8")
    else:
        shutil.rmtree(env.folder)
        if target == "leftover":
            (env.folder / "__pycache__").mkdir(parents=True)

    plugin_staging.settle_interrupted_updates(env.plugins)

    assert not backup.exists()
    assert not (env.folder / "engine.py").exists() or (env.folder / "manifest.json").is_file()
    assert (env.folder / "manifest.json").is_file() == (target == "unverified")


def test_an_uninstalled_engine_does_not_come_back_from_a_leftover_backup(installed):
    import shutil

    from app.tts_server import plugin_staging

    env = installed
    shutil.copytree(env.folder, env.plugins / f"{plugin_staging.UPDATE_BACKUP_PREFIX}tts_updfix")

    assert env.server.delete("/engines/updfix").status_code == 200
    plugin_staging.sweep_orphaned_staging_dirs(env.plugins)

    assert not env.folder.exists()
    assert _no_scratch_left(env)
