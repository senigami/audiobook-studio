"""Tests for the remote registry short-TTL cache in load_engine_registry."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

import app.engines.registry as registry_module
from app.engines.registry import load_engine_registry


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_fake_remote() -> dict:
    """Return a non-empty dict that load_engine_registry treats as a remote hit."""
    reg = MagicMock()
    return {"fake_engine": reg}


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def reset_cache():
    """Ensure each test starts with a clean cache state."""
    load_engine_registry.cache_clear()
    yield
    load_engine_registry.cache_clear()


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def test_two_calls_within_ttl_fetch_once():
    """Two consecutive calls within the TTL should only call _load_tts_server_registry once."""
    fake_remote = _make_fake_remote()
    call_count = 0

    def fake_fetch():
        nonlocal call_count
        call_count += 1
        return fake_remote

    with patch.object(registry_module, "_load_tts_server_registry", side_effect=fake_fetch):
        result1 = load_engine_registry()
        result2 = load_engine_registry()

    assert call_count == 1, f"Expected 1 fetch, got {call_count}"
    assert result1 is result2


def test_cache_clear_causes_refetch():
    """After cache_clear, the next call should fetch again."""
    fake_remote = _make_fake_remote()
    call_count = 0

    def fake_fetch():
        nonlocal call_count
        call_count += 1
        return fake_remote

    with patch.object(registry_module, "_load_tts_server_registry", side_effect=fake_fetch):
        load_engine_registry()
        assert call_count == 1

        load_engine_registry.cache_clear()

        load_engine_registry()
        assert call_count == 2, f"Expected 2 fetches after cache_clear, got {call_count}"


def test_expired_ttl_causes_refetch(monkeypatch):
    """When the cached entry is older than TTL, the next call should refetch."""
    fake_remote = _make_fake_remote()
    call_count = 0

    def fake_fetch():
        nonlocal call_count
        call_count += 1
        return fake_remote

    with patch.object(registry_module, "_load_tts_server_registry", side_effect=fake_fetch):
        load_engine_registry()
        assert call_count == 1

        # Wind the clock forward past the TTL
        import time
        original_monotonic = time.monotonic
        monkeypatch.setattr(
            registry_module.time,
            "monotonic",
            lambda: original_monotonic() + registry_module._REMOTE_CACHE_TTL + 1,
        )

        load_engine_registry()
        assert call_count == 2, f"Expected refetch after TTL expiry, got {call_count}"


def test_empty_remote_still_cached():
    """An empty remote result (TTS server unavailable) is cached to avoid hammering."""
    call_count = 0

    def fake_fetch():
        nonlocal call_count
        call_count += 1
        return {}

    with patch.object(registry_module, "_load_tts_server_registry", side_effect=fake_fetch), \
         patch.object(registry_module, "_load_local_registry", return_value={}):
        load_engine_registry()
        load_engine_registry()

    assert call_count == 1, f"Expected empty remote to be cached; got {call_count} fetches"


def test_a_fetch_started_before_a_clear_does_not_refill_the_cache():
    """#508: a stale in-flight fetch must not land after the save cleared the cache."""
    stale = {"stale": MagicMock()}
    fresh = {"fresh": MagicMock()}
    calls = []

    def fake_fetch():
        calls.append(1)
        if len(calls) == 1:
            # The settings save lands while the first fetch is still in flight.
            load_engine_registry.cache_clear()
            return stale
        return fresh

    with patch.object(registry_module, "_load_tts_server_registry", side_effect=fake_fetch):
        assert load_engine_registry() is stale
        assert load_engine_registry() is fresh

    assert len(calls) == 2


def _registration(*, verified: bool):
    manifest = MagicMock()
    manifest.verified = verified
    reg = MagicMock()
    reg.manifest = manifest
    return {"plug": reg}


@pytest.mark.parametrize("path, method, body", [
    ("/api/engines/plug/settings", "put", {"enabled": True}),
    ("/api/engines/plug/verify", "post", None),
])
def test_engine_changes_reach_the_enable_check_at_once(path, method, body):
    """#508: verifying or enabling an engine and queueing straight away must
    not read the engine as disabled from a registry cached before the change."""
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    from app.engines.bridge import create_voice_bridge
    from app.engines.bridge_remote import RemoteBridgeHandler

    snapshots = iter([_registration(verified=False), _registration(verified=True)])
    with patch.object(registry_module, "_load_tts_server_registry", side_effect=lambda: next(snapshots)), \
         patch("app.db.state.get_settings", return_value={"enabled_plugins": {}}), \
         patch.object(RemoteBridgeHandler, "update_settings", return_value={"status": "ok"}), \
         patch.object(RemoteBridgeHandler, "verify_engine", return_value={"ok": True}):
        assert create_voice_bridge().is_engine_enabled("plug") is False

        client = TestClient(fastapi_app)
        response = getattr(client, method)(path, json=body) if body is not None else getattr(client, method)(path)
        assert response.status_code == 200

        assert create_voice_bridge().is_engine_enabled("plug") is True


def test_an_engine_test_run_reaches_the_enable_check_at_once():
    """#508: the Engines page Test button verifies through run_test (the TTS
    Server's verify endpoint), so it must drop the cached registry too."""
    from app.engines.bridge import create_voice_bridge
    from app.engines.bridge_remote import RemoteBridgeHandler

    snapshots = iter([_registration(verified=False), _registration(verified=True)])
    with patch.object(registry_module, "_load_tts_server_registry", side_effect=lambda: next(snapshots)), \
         patch("app.db.state.get_settings", return_value={"enabled_plugins": {}}), \
         patch.object(RemoteBridgeHandler, "run_test", return_value={"ok": True}):
        bridge = create_voice_bridge()
        assert bridge.is_engine_enabled("plug") is False
        bridge.run_test("plug")
        assert bridge.is_engine_enabled("plug") is True
