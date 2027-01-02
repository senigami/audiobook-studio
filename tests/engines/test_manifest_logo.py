"""A manifest's ``logo`` paths are untrusted: they name files inside ``assets/`` or the plugin is refused."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.tts_server.health import _resolve_logo_url
from app.tts_server.plugin_loader import PluginLoadError, _validate_manifest

_BASE = {
    "studio_tts_manifest": "1.0",
    "contract_version": "1.0",
    "sdk_version": "1.0",
    "settings_schema_version": "1.0",
    "event_envelope_version": "1.0",
    "engine_id": "mock",
    "display_name": "Mock",
    "entry_class": "engine:MockEngine",
    "capabilities": ["synthesis"],
}


def _validate(logo) -> None:
    _validate_manifest(manifest={**_BASE, "logo": logo}, folder_name="tts_mock")


@pytest.mark.parametrize("logo", [
    {"svg": "assets/logo.svg"},
    {"svg": "assets/brand/logo.svg", "png": "assets/logo.png"},
    {},
])
def test_a_logo_inside_assets_loads(logo):
    _validate(logo)


@pytest.mark.parametrize("logo", [
    "assets/logo.svg",
    ["assets/logo.svg"],
    {"svg": 7},
    {"svg": "../tts_other/assets/logo.svg"},
    {"svg": "assets/../../secret.svg"},
    {"svg": "/etc/logo.svg"},
    {"png": "assets\\logo.png"},
    {"svg": "logo.svg"},
    {"svg": "assets/logo.png"},
    {"png": "assets/logo.svg"},
    {"svg": "assets/logo.svg", "gif": "assets/logo.gif"},
])
def test_a_bad_logo_is_refused_and_named(logo):
    with pytest.raises(PluginLoadError) as exc:
        _validate(logo)
    assert "logo" in str(exc.value)


def _plugin(tmp_path, logo):
    plugin_dir = tmp_path / "tts_engines" / "tts_mock"
    (plugin_dir / "assets").mkdir(parents=True, exist_ok=True)
    (plugin_dir / "assets" / "logo.svg").write_text("<svg/>", encoding="utf-8")
    (tmp_path / "tts_engines" / "outside.svg").write_text("<svg/>", encoding="utf-8")
    return SimpleNamespace(manifest={"logo": logo}, plugin_dir=plugin_dir, engine_id="mock")


def test_the_engine_list_survives_a_refused_plugin_with_a_bad_logo(tmp_path):
    # A refused plugin is still listed, with its manifest as written.
    assert _resolve_logo_url(_plugin(tmp_path, "assets/logo.svg")) is None
    assert _resolve_logo_url(_plugin(tmp_path, {"svg": "../outside.svg"})) is None
    assert _resolve_logo_url(_plugin(tmp_path, {"svg": 7, "png": None})) is None


def test_a_valid_logo_gets_its_asset_address(tmp_path):
    assert _resolve_logo_url(_plugin(tmp_path, {"svg": "assets/logo.svg"})) == "/api/engines/mock/assets/assets/logo.svg"
