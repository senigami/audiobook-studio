"""Tests for the optional manifest ``distribution`` block (plan 05 §1.2).

The block is OPTIONAL (absent → valid) but when present it must be shaped:
a dict whose known fields carry the right types. Free-form garbage in a
versioned contract is rejected at load time per the owner directive.
"""

from __future__ import annotations

import pytest

from app.tts_server.plugin_loader import PluginLoadError, _validate_manifest


def _minimal_manifest(**overrides) -> dict:
    manifest = {
        "studio_tts_manifest": "1.0",
        "contract_version": "1.0",
        "sdk_version": "1.0",
        "settings_schema_version": "1.0",
        "event_envelope_version": "1.0",
        "engine_id": "demo",
        "display_name": "Demo",
        "entry_class": "interface:DemoPlugin",
        "capabilities": ["synthesis"],
    }
    manifest.update(overrides)
    return manifest


def _distribution_block(**overrides) -> dict:
    block = {
        "host": "github",
        "base_url": "https://github.com",
        "repo": "audiobook-studio/tts-demo",
        "git_url": "https://github.com/audiobook-studio/tts-demo.git",
        "topic": "audiobook-studio-tts",
        "pin_ref": None,
        "official": True,
    }
    block.update(overrides)
    return block


class TestDistributionBlockValidation:

    def test_valid_distribution_block_passes(self):
        manifest = _minimal_manifest(distribution=_distribution_block())
        _validate_manifest(manifest=manifest, folder_name="tts_demo")

    def test_distribution_must_be_dict(self):
        manifest = _minimal_manifest(distribution="github.com/foo/bar")
        with pytest.raises(PluginLoadError, match="distribution"):
            _validate_manifest(manifest=manifest, folder_name="tts_demo")

    @pytest.mark.parametrize(
        ("field", "value"),
        [
            ("host", 42),
            ("base_url", 42),
            ("repo", 42),
            ("git_url", 42),
            ("topic", 42),
            ("pin_ref", 123),
            ("official", "yes"),
        ],
    )
    def test_typed_fields_reject_wrong_types(self, field: str, value):
        manifest = _minimal_manifest(distribution=_distribution_block(**{field: value}))
        with pytest.raises(PluginLoadError, match=f"distribution.{field}"):
            _validate_manifest(manifest=manifest, folder_name="tts_demo")

    def test_pin_ref_accepts_none_and_string(self):
        for pin_ref in (None, "v2.0.0"):
            manifest = _minimal_manifest(distribution=_distribution_block(pin_ref=pin_ref))
            _validate_manifest(manifest=manifest, folder_name="tts_demo")
