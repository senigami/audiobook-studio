import os
import sys
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.db.core import init_db


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app

    return TestClient(fastapi_app)


@pytest.fixture
def clean_db(tmp_path):
    db_path = str(tmp_path / "test_api_engines.db")
    if os.path.exists(db_path):
        os.unlink(db_path)
    os.environ["DB_PATH"] = db_path
    import app.db.core
    import importlib

    importlib.reload(app.db.core)
    init_db()

    yield

    if os.path.exists(db_path):
        os.unlink(db_path)


def test_get_registry_lists_the_official_engines_that_install_from_their_own_repos(clean_db, client):
    response = client.get("/api/engines/registry")
    assert response.status_code == 200
    by_id = {entry["id"]: entry for entry in response.json()}
    assert set(by_id) == {
        "tts_voxtral",
        "tts_elevenlabs",
        "tts_fishaudio",
        "tts_polly",
        "tts_azurespeech",
        "tts_googletts",
    } | ({"tts_macvoices"} if sys.platform == "darwin" else set())
    assert all(entry["trust_level"] == "official" for entry in by_id.values())
    assert by_id["tts_voxtral"]["repo_url"] == "https://github.com/senigami/studio-tts-voxtral.git"


def test_preview_github_plugin_delegates_to_bridge(clean_db, client):
    bridge = MagicMock()
    bridge.preview_github_plugin.return_value = {
        "ok": True,
        "engine_id": "xtts",
        "staging_token": "some-token"
    }

    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge):
        response = client.post(
            "/api/engines/preview_github",
            json={"git_url": "https://github.com/audiobook-studio/tts-xtts.git"}
        )

    assert response.status_code == 200
    assert response.json()["engine_id"] == "xtts"
    bridge.preview_github_plugin.assert_called_once_with("https://github.com/audiobook-studio/tts-xtts.git")


def test_preview_github_plugin_preserves_validation_status(clean_db, client):
    from app.engines.tts_client import TtsServerResponseError

    bridge = MagicMock()
    bridge.preview_github_plugin.side_effect = TtsServerResponseError(
        "TTS Server returned 400",
        status_code=400,
        detail="Plugin manifest failed validation.",
    )

    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge):
        response = client.post(
            "/api/engines/preview_github",
            json={"git_url": "https://github.com/audiobook-studio/bad-plugin.git"}
        )

    assert response.status_code == 400
    assert response.json()["message"] == "GitHub plugin preview failed validation"


def test_list_engines_no_longer_falls_back_during_tts_server_startup(clean_db, client):
    from app.engines.errors import EngineUnavailableError

    bridge = MagicMock()
    bridge.describe_registry.side_effect = EngineUnavailableError("TTS Server is starting up...")

    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        response = client.get("/api/engines")

    assert response.status_code == 503
    assert response.json()["message"] == "TTS Server is unavailable"


def test_update_engine_settings_and_refresh_delegate_to_bridge(clean_db, client):
    bridge = MagicMock()
    bridge.update_engine_settings.return_value = {"status": "ok", "engine_id": "xttslocal"}
    bridge.clear_engine_setting.return_value = {"status": "ok", "engine_id": "xttslocal", "setting": "computer_speed_multiplier", "cleared": True}
    bridge.refresh_plugins.return_value = {"status": "ok", "loaded_count": 2}

    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge), \
         patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge):
        update_response = client.put(
            "/api/engines/xttslocal/settings",
            json={"temperature": 0.8, "speaker_name": "Narrator"},
        )
        clear_response = client.delete("/api/engines/xttslocal/settings/computer_speed_multiplier")
        refresh_response = client.post("/api/engines/refresh")

    assert update_response.status_code == 200
    assert update_response.json() == {"status": "ok", "engine_id": "xttslocal"}
    assert clear_response.status_code == 200
    assert clear_response.json() == {
        "status": "ok",
        "engine_id": "xttslocal",
        "setting": "computer_speed_multiplier",
        "cleared": True,
    }
    assert refresh_response.status_code == 200
    assert refresh_response.json() == {"status": "ok", "loaded_count": 2}
    bridge.update_engine_settings.assert_called_once_with(
        "xttslocal",
        {"temperature": 0.8, "speaker_name": "Narrator"},
    )
    bridge.clear_engine_setting.assert_called_once_with("xttslocal", "computer_speed_multiplier")
    bridge.refresh_plugins.assert_called_once()


def test_install_engine_dependencies_returns_tts_server_error(clean_db, client):
    from app.engines.tts_client import TtsServerResponseError

    bridge = MagicMock()
    bridge.install_dependencies.side_effect = TtsServerResponseError(
        "TTS Server returned 500 for install: Dependency installation failed: pip exited 1"
    )

    with patch("app.api.routers.engines_plugins.create_voice_bridge", return_value=bridge):
        response = client.post("/api/engines/mockengine/install")

    assert response.status_code == 500
    assert response.json() == {
        "status": "error",
        "message": "Failed to install engine dependencies",
    }


def test_engine_test_endpoint_delegates_run_test(clean_db, client, tmp_path):
    bridge = MagicMock()
    bridge.run_test.return_value = {"ok": True, "message": "Test passed"}

    registration = SimpleNamespace(
        manifest=SimpleNamespace(
            module_path="tts_engines.tts_mock.plugin.server.engine",
        )
    )

    # Setup mock plugin assets folder
    plugin_dir = tmp_path / "tts_engines" / "tts_mock"
    assets_dir = plugin_dir / "assets"
    assets_dir.mkdir(parents=True)
    output_path = assets_dir / "test_output.wav"
    output_path.write_bytes(b"wav content")

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=bridge), \
         patch("app.engines.registry.load_engine_registry", return_value={"mockengine": registration}), \
         patch("app.core.config.PLUGINS_DIR", tmp_path / "tts_engines"):

        response = client.post("/api/engines/mockengine/test")

    assert response.status_code == 200
    data = response.json()
    assert data["ok"] is True
    assert data["audio_url"] == "/api/engines/mockengine/test/audio"
    assert isinstance(data["generated_at"], (int, float))
    bridge.run_test.assert_called_once_with("mockengine")


def test_engine_test_writes_last_test_into_plugin_data_not_plugin_folder(clean_db, client, tmp_path):
    """#477: last_test.json belongs to Studio's plugin data dir, never the plugin checkout."""
    bridge = MagicMock()
    bridge.run_test.return_value = {"ok": True, "message": "Test passed"}
    registration = SimpleNamespace(
        manifest=SimpleNamespace(module_path="tts_engines.tts_mock.plugin.server.engine")
    )
    plugin_dir = tmp_path / "tts_engines" / "tts_mock"
    assets_dir = plugin_dir / "assets"
    assets_dir.mkdir(parents=True)
    (assets_dir / "test_output.wav").write_bytes(b"wav content")
    plugin_data = tmp_path / "plugin_data"

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=bridge), \
         patch("app.engines.registry.load_engine_registry", return_value={"mockengine": registration}), \
         patch("app.core.config.PLUGINS_DIR", tmp_path / "tts_engines"), \
         patch("app.core.config.PLUGIN_DATA_DIR", plugin_data):
        response = client.post("/api/engines/mockengine/test")

    assert response.status_code == 200
    assert not (assets_dir / "last_test.json").exists()
    import json
    stored = json.loads((plugin_data / "mockengine" / "last_test.json").read_text(encoding="utf-8"))
    assert stored == response.json()


def test_engine_test_endpoint_handles_tts_server_registry_shape(clean_db, client, tmp_path):
    bridge = MagicMock()
    bridge.run_test.return_value = {"ok": True, "message": "Test passed"}

    registration = SimpleNamespace(
        manifest=SimpleNamespace(
            module_path="tts_server.plugin.xtts",
        )
    )

    plugin_dir = tmp_path / "tts_engines" / "tts_xtts"
    assets_dir = plugin_dir / "assets"
    assets_dir.mkdir(parents=True)
    (assets_dir / "test_output.wav").write_bytes(b"wav content")

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=bridge), \
         patch("app.engines.registry.load_engine_registry", return_value={"xtts": registration}), \
         patch("app.core.config.PLUGINS_DIR", tmp_path / "tts_engines"):
        response = client.post("/api/engines/xtts/test")

    assert response.status_code == 200
    data = response.json()
    assert data["ok"] is True
    assert data["audio_url"] == "/api/engines/xtts/test/audio"
    assert isinstance(data["generated_at"], (int, float))
    bridge.run_test.assert_called_once_with("xtts")


def test_get_test_audio_returns_file_from_plugin_assets(clean_db, client, tmp_path):
    registration = SimpleNamespace(
        manifest=SimpleNamespace(
            module_path="tts_engines.tts_mock.plugin.server.engine",
        )
    )

    # Setup mock plugin assets folder
    plugin_dir = tmp_path / "tts_engines" / "tts_mock"
    assets_dir = plugin_dir / "assets"
    assets_dir.mkdir(parents=True)
    audio_path = assets_dir / "test_output.wav"
    audio_path.write_bytes(b"plugin wav content")

    with patch("app.engines.registry.load_engine_registry", return_value={"mockengine": registration}), \
         patch("app.core.config.PLUGINS_DIR", tmp_path / "tts_engines"):
        response = client.get("/api/engines/mockengine/test/audio")

    assert response.status_code == 200
    assert response.content == b"plugin wav content"


def test_get_test_audio_resolves_tts_server_registry_shape(clean_db, client, tmp_path):
    registration = SimpleNamespace(
        manifest=SimpleNamespace(
            module_path="tts_server.plugin.xtts",
        )
    )

    plugin_dir = tmp_path / "tts_engines" / "tts_xtts"
    assets_dir = plugin_dir / "assets"
    assets_dir.mkdir(parents=True)
    audio_path = assets_dir / "test_output.wav"
    audio_path.write_bytes(b"remote registry wav content")

    with patch("app.engines.registry.load_engine_registry", return_value={"xtts": registration}), \
         patch("app.core.config.PLUGINS_DIR", tmp_path / "tts_engines"):
        response = client.get("/api/engines/xtts/test/audio")

    assert response.status_code == 200
    assert response.content == b"remote registry wav content"


# ---------------------------------------------------------------------------
# Security tests: path-injection and stack-trace-exposure
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("traversal_id", [
    # FastAPI normalises URL-level ../ before our code sees it, so the ids
    # that actually reach the handler are those that survive routing.
    # These are ids that pass routing but must be rejected by _check_engine_id.
    ".hidden",
    "UPPER",
    "has-UPPER",
    "123starts-digit",
])
def test_path_using_routes_reject_invalid_engine_id(client, tmp_path, traversal_id):
    """Non-conforming engine ids must return 400 from path-using routes."""
    # Routes that invoke _check_engine_id and touch the filesystem.
    routes = [
        ("GET", f"/api/engines/{traversal_id}/test/audio"),
        ("POST", f"/api/engines/{traversal_id}/test"),
        ("GET", f"/api/engines/{traversal_id}/dev/scenarios"),
        ("GET", f"/api/engines/{traversal_id}/assets/assets/icon.svg"),
    ]
    for method, url in routes:
        response = client.request(method, url)
        assert response.status_code == 400, (
            f"{method} {url!r} should return 400 for engine_id={traversal_id!r}, "
            f"got {response.status_code}"
        )
        # Must not expose Python exception text
        body = response.text
        assert "Traceback" not in body
        assert "Exception" not in body


def test_invalid_engine_id_does_not_touch_disk(client, tmp_path, monkeypatch):
    """An invalid engine id must not cause any filesystem access."""
    # Patch load_engine_registry so it would be called if we got past validation.
    registry_called = []

    def fake_registry():
        registry_called.append(True)
        return {}

    monkeypatch.setattr(
        "app.engines.registry.load_engine_registry", fake_registry
    )

    # ".hidden" is an invalid id that makes it through routing.
    response = client.get("/api/engines/.hidden/test/audio")
    assert response.status_code == 400
    # Registry must not have been consulted — validation fires first.
    assert not registry_called, "Registry should not be called for invalid engine_id"


def test_exception_in_handler_returns_generic_message(client, monkeypatch):
    """An unexpected exception in a handler must not expose traceback/exception text."""
    from unittest.mock import MagicMock

    bridge = MagicMock()
    bridge.run_test.side_effect = RuntimeError("internal detail that must not leak")

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=bridge):
        response = client.post("/api/engines/mockengine/test")

    assert response.status_code == 500
    body = response.json()
    assert body["ok"] is False
    # Generic message — no exception internals
    assert "internal detail that must not leak" not in body["message"]
    assert "Traceback" not in body["message"]
    assert body["message"] == "Engine test failed"


def test_unavailable_error_returns_generic_message_not_exception_text(client):
    """EngineUnavailableError must not expose its message string to clients."""
    from app.engines.errors import EngineUnavailableError

    bridge = MagicMock()
    bridge.describe_registry.side_effect = EngineUnavailableError(
        "internal server address 10.0.0.1:5555 unreachable"
    )

    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge):
        response = client.get("/api/engines")

    assert response.status_code == 503
    body = response.json()
    assert "10.0.0.1" not in body["message"]
    assert body["message"] == "TTS Server is unavailable"


# ===========================================================================
# W-PAR task 014: GET/PUT /api/engines/{engine_id}/concurrency
# ===========================================================================


def _fake_registry(engine_ids):
    from types import SimpleNamespace

    return {eid: SimpleNamespace() for eid in engine_ids}


def test_get_concurrency_returns_manifest_and_effective_caps(clean_db, client):
    from app.orchestration.scheduler.resources import ResourceClaim
    from app.db.state import update_settings

    update_settings({"tts_parallel_cap": 2, "tts_engine_caps": {}})
    fake_claim = ResourceClaim(engine_class="gpu", cap=4, engine_id="xtts", manifest_max=4)

    with patch("app.engines.registry.load_engine_registry", return_value=_fake_registry(["xtts"])), \
         patch("app.orchestration.scheduler.cap_limits.local_engine_ids", return_value=[]), \
         patch("app.orchestration.tasks.synthesis._manifest_resource_claim", return_value=fake_claim):
        response = client.get("/api/engines/concurrency")

    assert response.status_code == 200
    body = response.json()
    assert body["global_cap"] == 2
    assert body["global_cap_is_auto"] is False
    assert len(body["engines"]) == 1
    entry = body["engines"][0]
    assert entry["engine_id"] == "xtts"
    assert entry["engine_class"] == "gpu"
    assert entry["manifest_max"] == 4
    assert entry["requested_cap"] == 2
    assert entry["effective_cap"] == 2
    assert entry["active_count"] == 0
    assert "hard_max" in entry
    assert "global_hard_max" in body


def test_put_concurrency_sets_override_within_ceiling(clean_db, client):
    from app.orchestration.scheduler.resources import ResourceClaim
    from app.db.state import update_settings

    update_settings({"tts_parallel_cap": 2, "tts_engine_caps": {}})
    fake_claim = ResourceClaim(engine_class="gpu", cap=4, engine_id="xtts", manifest_max=4)

    with patch("app.orchestration.tasks.synthesis._manifest_resource_claim", return_value=fake_claim):
        response = client.put("/api/engines/xtts/concurrency", json={"cap": 3})

    assert response.status_code == 200
    body = response.json()
    assert body["requested_cap"] == 3
    assert body["effective_cap"] == 3
    assert body["manifest_max"] == 4


def test_put_concurrency_rejects_out_of_range_with_422(clean_db, client):
    from app.orchestration.scheduler.resources import ResourceClaim

    fake_claim = ResourceClaim(engine_class="gpu", cap=4, engine_id="xtts", manifest_max=4)

    with patch("app.orchestration.tasks.synthesis._manifest_resource_claim", return_value=fake_claim):
        response = client.put("/api/engines/xtts/concurrency", json={"cap": 7})

    assert response.status_code == 422
    body = response.json()
    assert body["detail"]["code"] == "cap_out_of_range"
    assert body["detail"]["manifest_max"] == 4


def test_put_concurrency_null_cap_clears_override(clean_db, client):
    from app.orchestration.scheduler.resources import ResourceClaim
    from app.db.state import get_settings, update_settings

    update_settings({"tts_parallel_cap": 2, "tts_engine_caps": {}})
    fake_claim = ResourceClaim(engine_class="gpu", cap=4, engine_id="xtts", manifest_max=4)

    with patch("app.orchestration.tasks.synthesis._manifest_resource_claim", return_value=fake_claim):
        set_response = client.put("/api/engines/xtts/concurrency", json={"cap": 3})
        assert set_response.status_code == 200
        assert get_settings()["tts_engine_caps"].get("xtts") == 3

        clear_response = client.put("/api/engines/xtts/concurrency", json={"cap": None})
        assert clear_response.status_code == 200

    assert "xtts" not in get_settings()["tts_engine_caps"]


def test_put_concurrency_rejects_invalid_engine_id_format(clean_db, client):
    response = client.put("/api/engines/NOT-A-VALID-ID!!/concurrency", json={"cap": 1})
    assert response.status_code == 400


def test_failed_engine_test_says_why(client):
    """The TTS Server reports the reason under ``error``."""
    bridge = MagicMock()
    bridge.run_test.return_value = {"engine_id": "mockengine", "ok": False, "error": "No API key set"}

    with patch("app.api.routers.engines_test.create_voice_bridge", return_value=bridge):
        response = client.post("/api/engines/mockengine/test")

    assert response.status_code == 400
    assert response.json()["message"] == "Test failed: No API key set"


def _put_settings(client, bridge, settings, *, waiting):
    with patch("app.api.routers.engines_registry.create_voice_bridge", return_value=bridge), \
         patch("app.domain.chapters.engine_usage.engine_has_pending_work", return_value=waiting):
        return client.put("/api/engines/xttslocal/settings", json=settings)


@pytest.mark.parametrize("settings, waiting, verified, status", [
    ({"model": "b"}, True, True, 409),
    ({"model": "b"}, False, True, 200),
    # Its lines fail already, so a change is the way out.
    ({"model": "b"}, True, False, 200),
    ({"enabled": False}, True, True, 200),
])
def test_a_setting_waits_for_the_lines_it_would_fail(clean_db, client, settings, waiting, verified, status):
    bridge = MagicMock()
    bridge.describe_registry.return_value = [{"engine_id": "xttslocal", "verified": verified}]
    bridge.update_engine_settings.return_value = {"ok": True}

    response = _put_settings(client, bridge, settings, waiting=waiting)

    assert response.status_code == status
    assert bridge.update_engine_settings.called == (status == 200)
    if status == 409:
        assert "still has lines to render" in response.json()["message"]


@pytest.mark.parametrize("server_status, detail, status, message", [
    (400, "Add an API key first.", 400, "Add an API key first."),
    (422, {"message": "Settings validation failed", "errors": ["speed must be a number"]}, 422,
     "Settings validation failed: speed must be a number"),
    (500, "Traceback: /Users/jane/secret", 500, "Failed to update engine settings"),
])
def test_a_refused_setting_says_why(clean_db, client, server_status, detail, status, message):
    import httpx
    from app.engines.tts_client import _raise_for_status

    bridge = MagicMock()
    bridge.update_engine_settings.side_effect = lambda *_: _raise_for_status(
        httpx.Response(server_status, json={"detail": detail}), "http://tts/engines/xttslocal/settings",
    )
    response = _put_settings(client, bridge, {"model": "b"}, waiting=False)

    assert response.status_code == status
    assert response.json() == {"status": "error", "message": message}


@pytest.mark.parametrize("circuit_open, restarting", [(False, True), (True, False)])
def test_home_tells_a_restart_from_no_engines(clean_db, client, circuit_open, restarting):
    from app.engines.errors import EngineUnavailableError

    bridge = MagicMock()
    bridge.describe_registry.side_effect = EngineUnavailableError("down")
    watchdog = MagicMock()
    watchdog.is_healthy.return_value = False
    watchdog.is_circuit_open.return_value = circuit_open
    with patch("app.engines.bridge.create_voice_bridge", return_value=bridge), \
         patch("app.engines.watchdog.get_watchdog", return_value=watchdog):
        home = client.get("/api/home").json()

    assert home["engines"] == []
    assert home["system_info"]["engines_restarting"] is restarting
