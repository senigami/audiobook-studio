"""An official registry engine installs through the real routes, loads, and survives a TTS Server restart.

No network. The registry entry names a GitHub URL the way the shipped one does;
git's ``insteadOf`` rewrites that URL to a local bare repository, so the real
URL validator, registry lookup, pinned checkout, confirm step and plugin loader
all run unchanged. The repository has a commit after the pinned one to prove the
install lands on the pin, not the branch tip.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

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
REPO_URL = "https://github.com/senigami/studio-tts-fixture.git"

ENGINE_SOURCE = """
from studio_plugin_sdk import StudioTTSEngine, TTSResult


class FixtureEngine(StudioTTSEngine):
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
        "engine_id": "fixture",
        "display_name": "Fixture Cloud",
        "version": version,
        "entry_class": "engine:FixtureEngine",
        "capabilities": ["synthesis"],
        "distribution": {
            "host": "github",
            "base_url": "https://github.com",
            "repo": "senigami/studio-tts-fixture",
            "git_url": REPO_URL,
            "official": True,
        },
    }


@pytest.fixture()
def official_install(tmp_path, monkeypatch):
    """Return (plugins dir, pinned sha) with git, the registry and the TTS Server pointed at tmp state."""
    import app.engines.official_registry as registry_mod
    import app.tts_server.plugin_staging as staging_mod
    import app.tts_server.server as server_mod

    work = tmp_path / "work"
    work.mkdir()
    _git("init", "-q", "-b", "main", cwd=work)
    (work / "engine.py").write_text(ENGINE_SOURCE, encoding="utf-8")
    (work / "manifest.json").write_text(json.dumps(_manifest("1.0.0")), encoding="utf-8")
    _git("add", "-A", cwd=work)
    _git("commit", "-q", "-m", "pinned", cwd=work)
    pinned = _git("rev-parse", "HEAD", cwd=work)
    (work / "manifest.json").write_text(json.dumps(_manifest("2.0.0")), encoding="utf-8")
    _git("commit", "-q", "-am", "after the pin", cwd=work)
    bare_root = tmp_path / "remotes"
    bare_root.mkdir()
    _git("clone", "-q", "--bare", str(work), str(bare_root / "studio-tts-fixture.git"), cwd=tmp_path)

    # Rewrite the GitHub owner prefix to the local remotes; every git child process inherits it.
    monkeypatch.setenv("GIT_CONFIG_COUNT", "1")
    monkeypatch.setenv("GIT_CONFIG_KEY_0", f"url.file://{bare_root}/.insteadOf")
    monkeypatch.setenv("GIT_CONFIG_VALUE_0", "https://github.com/senigami/")

    registry_file = tmp_path / "registry.json"
    registry_file.write_text(
        json.dumps(
            {
                "registry_version": "1.0",
                "plugins": [
                    {
                        "id": "tts_fixture",
                        "name": "Fixture Cloud",
                        "summary": "A fixture engine.",
                        "trust_level": "official",
                        "repo_url": REPO_URL,
                        "commit": pinned,
                        "version": "1.0.0",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(registry_mod, "REGISTRY_PATH", registry_file)

    plugins = tmp_path / "plugins"
    plugins.mkdir()
    import app.core.config as config_mod

    monkeypatch.setattr(config_mod, "PLUGINS_DIR", plugins)
    monkeypatch.setattr(server_mod, "_plugins_dir", plugins)
    monkeypatch.setattr(server_mod, "_plugins", [])
    monkeypatch.setattr(staging_mod, "_staging", {})

    # The Studio app reaches the TTS Server over HTTP; route those calls into the in-process server app.
    server = TestClient(server_mod.app)

    def via_server(url, **kwargs):
        path = httpx.URL(url).path
        return server.request("GET" if kwargs.get("json", ...) is ... else "POST", path, json=kwargs.get("json"))

    monkeypatch.setattr("app.engines.tts_client.httpx.post", via_server)
    from app.engines.tts_client import TtsClient

    # The suite-wide autouse fixture stubs the client; this test needs the real one.
    monkeypatch.setattr(
        "app.engines.bridge_remote.RemoteBridgeHandler._get_tts_client",
        lambda self: TtsClient("http://127.0.0.1:7862"),
    )
    monkeypatch.setattr("app.engines.tts_client.httpx.get", lambda url, **kw: server.get(httpx.URL(url).path))
    return plugins, pinned, server


def _loaded(row: dict) -> bool:
    return row["status"] not in {"not_loaded", "invalid_config"} and not row["verification_error"]


def test_official_entry_installs_at_the_pin_loads_and_survives_a_restart(official_install):
    plugins, pinned, server = official_install
    import app.core.config as config
    import app.tts_server.server as server_mod
    from app.api.web import app as studio_app

    studio = TestClient(studio_app)

    from app.engines import behavior

    # An upgrade can leave an engine folder with no manifest behind; it must not block the install.
    (plugins / "tts_fixture" / "__pycache__").mkdir(parents=True)
    behavior.clear_manifest_caches()
    assert behavior.is_engine_locally_available("fixture") is False

    # Settings a user saved while the engine shipped in the checkout live outside the plugin folder.
    seeded = Path(config.PLUGIN_DATA_DIR) / "fixture"
    seeded.mkdir(parents=True)
    (seeded / "settings.json").write_text(json.dumps({"api_key": "kept"}), encoding="utf-8")

    listed = studio.get("/api/engines/registry").json()
    assert [e["id"] for e in listed] == ["tts_fixture"]
    assert listed[0]["trust_level"] == "official"

    preview = studio.post("/api/engines/preview_github", json={"git_url": REPO_URL})
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body.get("engine_id") == "fixture", body
    assert body["version"] == "1.0.0", "staged the branch tip instead of the pinned commit"
    assert body["official"] is True, body
    assert not (plugins / "tts_fixture").exists(), "code must not install before the confirm step"

    confirm = studio.post(f"/api/engines/confirm/{body['staging_token']}")
    assert confirm.status_code == 200, confirm.text
    installed = plugins / "tts_fixture"
    assert (installed / "manifest.json").is_file()
    assert _git("rev-parse", "HEAD", cwd=installed) == pinned

    def engine_rows():
        return {row["engine_id"]: row for row in server.get("/engines").json()}

    assert behavior.is_engine_locally_available("fixture") is True, "the app's manifest cache must refresh after the install"
    assert _loaded(engine_rows()["fixture"])
    assert engine_rows()["fixture"]["current_settings"].get("enabled") is not True
    from app.tts_server.settings_store import load_settings

    assert load_settings(installed)["api_key"] == "kept", "settings saved before the install must still apply"
    # Trust is registry membership of the repo the installed manifest names.
    from app.engines.official_registry import pinned_commit_for

    installed_url = json.loads((installed / "manifest.json").read_text(encoding="utf-8"))["distribution"]["git_url"]
    assert pinned_commit_for(installed_url) == pinned

    # A restart rediscovers plugins from disk, the way boot does.
    server_mod._plugins = []
    assert "fixture" not in engine_rows()
    server_mod.load_plugins(plugins)
    assert _loaded(engine_rows()["fixture"])
    assert not list(plugins.glob(".preview_*"))
