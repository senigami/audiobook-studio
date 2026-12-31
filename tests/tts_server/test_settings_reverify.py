"""Engine verification across settings saves (#568).

Two contracts:

* Turning an engine on or off is not a settings change. A plugin verified and
  then enabled must still be verified the next time the TTS Server loads it
  (the bug: ``enabled`` was part of the settings hash, so every engine enabled
  after it was verified lost its verification at the next start).
* ``PUT /engines/{id}/settings`` says whether the save cleared verification
  (``verification_cleared``) so the client can re-verify at once instead of
  leaving the engine silently unverified.

Real plugin folders under tmp_path; only the plugin-data root is redirected.
"""

from __future__ import annotations

import json
import textwrap

import pytest

from app.tts_server.plugin_loader import _load_plugin
from app.tts_server.settings_store import (
    calculate_verification_metadata,
    load_state,
    save_settings,
    save_state,
)

_ENGINE_SRC = """
from app.engines.voice.sdk import TTSResult

class ReverifyMockEngine:
    def info(self): return {}
    def check_env(self): return True, "OK"
    def check_request(self, req): return True, "OK"
    def synthesize(self, req): return TTSResult(ok=True, output_path=req.output_path)
    def settings_schema(self):
        return {
            "properties": {
                "model": {"type": "string", "enum": ["a", "b"], "default": "a"},
            }
        }
"""

_SCHEMA = {"properties": {"model": {"type": "string", "enum": ["a", "b"], "default": "a"}}}


def _manifest(engine_id: str) -> dict:
    return {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": engine_id,
        "display_name": "Reverify Mock",
        "entry_class": "engine:ReverifyMockEngine",
        "capabilities": ["synthesis"],
        "version": "1.0.0",
    }


@pytest.fixture
def verified_plugin(tmp_path, monkeypatch):
    """A plugin folder whose saved state says it was verified with its current settings."""
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data")
    engine_id = "reverifymock"
    plugin_dir = tmp_path / f"tts_{engine_id}"
    plugin_dir.mkdir()
    manifest = _manifest(engine_id)
    (plugin_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (plugin_dir / "engine.py").write_text(textwrap.dedent(_ENGINE_SRC), encoding="utf-8")
    (plugin_dir / "settings_schema.json").write_text(json.dumps(_SCHEMA), encoding="utf-8")

    save_settings(plugin_dir, {"model": "a"})
    save_state(
        plugin_dir,
        {
            "verified": True,
            "verification_error": None,
            "metadata": calculate_verification_metadata(plugin_dir, manifest),
        },
    )
    plugin = _load_plugin(plugin_dir=plugin_dir, folder_name=plugin_dir.name)
    assert plugin.verified is True
    return plugin


@pytest.fixture
def client(verified_plugin, monkeypatch):
    from fastapi.testclient import TestClient

    from app.tts_server import server as server_module

    monkeypatch.setattr(server_module, "_plugins", [verified_plugin])
    return TestClient(server_module.app)


def _reload(plugin):
    return _load_plugin(plugin_dir=plugin.plugin_dir, folder_name=plugin.folder_name)


def test_enabling_a_verified_engine_keeps_verification_after_reload(client, verified_plugin):
    response = client.put("/engines/reverifymock/settings", json={"settings": {"enabled": True}})
    assert response.status_code == 200, response.text
    assert response.json()["verification_cleared"] is False

    reloaded = _reload(verified_plugin)

    assert reloaded.verified is True
    assert reloaded.verification_error is None


def test_disabling_a_verified_engine_keeps_verification_after_reload(client, verified_plugin):
    client.put("/engines/reverifymock/settings", json={"settings": {"enabled": True}})
    client.put("/engines/reverifymock/settings", json={"settings": {"enabled": False}})

    assert _reload(verified_plugin).verified is True


def test_changing_a_setting_clears_verification_and_says_so(client, verified_plugin):
    response = client.put("/engines/reverifymock/settings", json={"settings": {"model": "b"}})

    assert response.status_code == 200, response.text
    assert response.json()["verification_cleared"] is True
    assert verified_plugin.verified is False
    assert load_state(verified_plugin.plugin_dir)["verified"] is False
    assert _reload(verified_plugin).verified is False


def test_saving_unchanged_settings_keeps_verification(client, verified_plugin):
    response = client.put("/engines/reverifymock/settings", json={"settings": {"model": "a"}})

    assert response.json()["verification_cleared"] is False
    assert verified_plugin.verified is True


def test_verification_saved_before_the_fix_survives_an_enabled_flag(tmp_path, monkeypatch):
    """A state.json written while ``enabled`` was still hashed must not force a re-verify."""
    import hashlib

    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data")
    engine_id = "legacymock"
    plugin_dir = tmp_path / f"tts_{engine_id}"
    plugin_dir.mkdir()
    manifest = _manifest(engine_id)
    (plugin_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (plugin_dir / "engine.py").write_text(textwrap.dedent(_ENGINE_SRC), encoding="utf-8")
    (plugin_dir / "settings_schema.json").write_text(json.dumps(_SCHEMA), encoding="utf-8")

    settings = {"enabled": True, "model": "a"}
    save_settings(plugin_dir, settings)
    old_blob = json.dumps(settings, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    metadata = calculate_verification_metadata(plugin_dir, manifest)
    metadata["settings_hash"] = hashlib.sha256(old_blob.encode("utf-8")).hexdigest()
    save_state(plugin_dir, {"verified": True, "verification_error": None, "metadata": metadata})

    plugin = _load_plugin(plugin_dir=plugin_dir, folder_name=plugin_dir.name)

    assert plugin.verified is True
    # The saved metadata is rewritten in the current form, so the next load
    # matches directly.
    assert load_state(plugin_dir)["metadata"] == calculate_verification_metadata(plugin_dir, manifest)


def _bare_plugin_dir(tmp_path, monkeypatch, engine_id):
    monkeypatch.setattr("app.core.config.PLUGIN_DATA_DIR", tmp_path / "plugin_data")
    plugin_dir = tmp_path / f"tts_{engine_id}"
    plugin_dir.mkdir()
    manifest = _manifest(engine_id)
    (plugin_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (plugin_dir / "engine.py").write_text(textwrap.dedent(_ENGINE_SRC), encoding="utf-8")
    (plugin_dir / "settings_schema.json").write_text(json.dumps(_SCHEMA), encoding="utf-8")
    return plugin_dir, manifest


def test_verified_before_any_settings_were_saved_then_enabled_stays_verified(tmp_path, monkeypatch):
    """The fresh-install path: verify first (no settings.json yet), then switch on."""
    plugin_dir, manifest = _bare_plugin_dir(tmp_path, monkeypatch, "freshmock")
    save_state(
        plugin_dir,
        {"verified": True, "verification_error": None, "metadata": calculate_verification_metadata(plugin_dir, manifest)},
    )
    save_settings(plugin_dir, {"enabled": True})

    assert _load_plugin(plugin_dir=plugin_dir, folder_name=plugin_dir.name).verified is True


def test_verification_saved_before_the_fix_while_off_survives_being_switched_on(tmp_path, monkeypatch):
    """Old-form hash taken with enabled false; the engine was switched on before upgrading."""
    import hashlib

    plugin_dir, manifest = _bare_plugin_dir(tmp_path, monkeypatch, "offthenon")
    old_settings = {"enabled": False, "model": "a"}
    save_settings(plugin_dir, old_settings)
    metadata = calculate_verification_metadata(plugin_dir, manifest)
    old_blob = json.dumps(old_settings, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    metadata["settings_hash"] = hashlib.sha256(old_blob.encode("utf-8")).hexdigest()
    save_state(plugin_dir, {"verified": True, "verification_error": None, "metadata": metadata})
    save_settings(plugin_dir, {"enabled": True, "model": "a"})

    assert _load_plugin(plugin_dir=plugin_dir, folder_name=plugin_dir.name).verified is True


def test_verification_saved_before_the_fix_is_still_lost_when_a_real_setting_changed(tmp_path, monkeypatch):
    import hashlib

    plugin_dir, manifest = _bare_plugin_dir(tmp_path, monkeypatch, "realchange")
    old_settings = {"enabled": True, "model": "a"}
    save_settings(plugin_dir, old_settings)
    metadata = calculate_verification_metadata(plugin_dir, manifest)
    old_blob = json.dumps(old_settings, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    metadata["settings_hash"] = hashlib.sha256(old_blob.encode("utf-8")).hexdigest()
    save_state(plugin_dir, {"verified": True, "verification_error": None, "metadata": metadata})
    save_settings(plugin_dir, {"enabled": True, "model": "b"})

    plugin = _load_plugin(plugin_dir=plugin_dir, folder_name=plugin_dir.name)
    assert plugin.verified is False
    assert plugin.verification_error == "Engine settings changed since it was last verified. Please re-verify."
