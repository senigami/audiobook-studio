"""Voice-bundle import refuses unsafe member names, oversized archives and unreadable versions."""
import asyncio
import io
import json
import zipfile
from unittest.mock import patch

import pytest

from app.domain.voices.bundles import VoiceBundleError, import_voice_bundle

_VOICE = {"version": 2, "name": "Probe Voice", "id": "probe-voice"}
_PROFILE = {"variant_name": "Default", "engine": "xtts"}


def _zip(members: dict[str, bytes | str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in members.items():
            zf.writestr(name, data)
    return buf.getvalue()


def _bundle(voice=None, extra=None, bundle_json=None) -> bytes:
    members = {
        "voice.json": json.dumps(_VOICE if voice is None else voice),
        "Default/profile.json": json.dumps(_PROFILE),
        "Default/sample.mp3": b"mp3",
    }
    if bundle_json is not None:
        members["bundle.json"] = json.dumps(bundle_json)
    members.update(extra or {})
    return _zip(members)


@pytest.fixture
def voices_root(tmp_path):
    root = tmp_path / "voices"
    root.mkdir()
    with patch("app.core.config.VOICES_DIR", root, create=True), \
            patch("app.domain.voices.manifest.VOICES_DIR", root, create=True):
        yield root


class TestMemberNames:
    @pytest.mark.parametrize("name", ["Default/C:\\x.wav", "Default\\x.wav", "Default/C:x.wav"])
    def test_backslash_or_colon_member_is_refused(self, voices_root, name):
        with pytest.raises(VoiceBundleError):
            import_voice_bundle(voices_root, _bundle(extra={name: b"riff"}))

        assert [p.name for p in voices_root.iterdir()] == []

    def test_valid_bundle_still_imports(self, voices_root):
        result = import_voice_bundle(voices_root, _bundle(extra={"Default/1.wav": b"riff"}))

        assert (voices_root / result["voice_name"] / "Default" / "1.wav").read_bytes() == b"riff"


class TestSizeCaps:
    def test_member_count_over_cap_is_refused(self, voices_root):
        with patch("app.tts_server.plugin_staging.MAX_PLUGIN_ZIP_MEMBERS", 3):
            with pytest.raises(VoiceBundleError):
                import_voice_bundle(voices_root, _bundle(extra={"Default/1.wav": b"a"}))

        assert [p.name for p in voices_root.iterdir()] == []

    def test_declared_uncompressed_size_over_cap_is_refused_before_any_read(self, voices_root):
        bundle = _bundle(extra={"Default/1.wav": b"\0" * 4096})

        with patch("app.tts_server.plugin_staging.MAX_PLUGIN_UNCOMPRESSED_BYTES", 1024), \
                patch("app.domain.voices.bundles._read_member_bounded") as read:
            with pytest.raises(VoiceBundleError):
                import_voice_bundle(voices_root, bundle)

        read.assert_not_called()

    def test_real_bytes_over_remaining_budget_are_refused(self, voices_root):
        # Each member is under the cap alone, so only the running budget can stop it.
        with patch("app.tts_server.plugin_staging.MAX_PLUGIN_UNCOMPRESSED_BYTES", 4500), \
                patch("app.tts_server.plugin_staging._reject_oversized_zip"):
            with pytest.raises(VoiceBundleError):
                import_voice_bundle(voices_root, _bundle(extra={
                    "Default/1.wav": b"\0" * 4096, "Default/2.wav": b"\0" * 4096,
                }))


class TestVersions:
    def test_missing_version_is_refused(self, voices_root):
        with pytest.raises(VoiceBundleError):
            import_voice_bundle(voices_root, _bundle(voice={"name": "Probe Voice"}))

    def test_unsupported_voice_version_is_refused(self, voices_root):
        with pytest.raises(VoiceBundleError):
            import_voice_bundle(voices_root, _bundle(voice={**_VOICE, "version": 99}))

    def test_unsupported_spec_version_is_refused(self, voices_root):
        voice = {"name": "Probe Voice", "spec_version": "9.0"}
        with pytest.raises(VoiceBundleError):
            import_voice_bundle(voices_root, _bundle(voice=voice))

    def test_unsupported_bundle_schema_version_is_refused(self, voices_root):
        with pytest.raises(VoiceBundleError):
            import_voice_bundle(voices_root, _bundle(bundle_json={"schema_version": 99}))

    def test_bundle_manifest_without_version_is_refused(self, voices_root):
        with pytest.raises(VoiceBundleError):
            import_voice_bundle(voices_root, _bundle(bundle_json={"voice_name": "Probe Voice"}))

    def test_supported_versions_import(self, voices_root):
        voice = {"name": "Probe Voice", "spec_version": "1.0"}
        result = import_voice_bundle(voices_root, _bundle(voice=voice, bundle_json={"schema_version": 1}))

        assert (voices_root / result["voice_name"] / "voice.json").exists()


def test_import_route_runs_off_the_event_loop(clean_db, voices_root, client):
    on_loop = []

    def spy(root, data):
        try:
            asyncio.get_running_loop()
            on_loop.append(True)
        except RuntimeError:
            on_loop.append(False)
        return import_voice_bundle(root, data)

    with patch("app.api.routers.voices_bundles.import_voice_bundle", spy):
        response = client.post(
            "/api/voices/bundle/import",
            files={"file": ("probe.voice.zip", io.BytesIO(_bundle()), "application/zip")},
        )

    assert response.status_code == 200
    assert on_loop == [False]


def test_upload_over_the_cap_is_refused_with_413_before_the_import_runs(clean_db, voices_root, client):
    with patch("app.api.routers.engines_plugins.MAX_PLUGIN_UPLOAD_BYTES", 64), \
            patch("app.api.routers.voices_bundles.import_voice_bundle") as run:
        response = client.post(
            "/api/voices/bundle/import",
            files={"file": ("big.voice.zip", io.BytesIO(_bundle(extra={"Default/1.wav": b"\0" * 4096})), "application/zip")},
        )

    assert response.status_code == 413
    run.assert_not_called()


def test_payload_members_are_streamed_to_disk_never_read_whole(voices_root):
    from app.domain.voices import bundles

    bundle = _bundle(extra={"Default/1.wav": b"\x01" * 5000})
    whole_reads = []
    real = bundles._read_member_bounded

    def spy(zf, name, max_bytes):
        whole_reads.append(name)
        return real(zf, name, max_bytes)

    with patch("app.tts_server.plugin_staging._STREAM_CHUNK_BYTES", 1024), \
            patch.object(bundles, "_read_member_bounded", spy):
        result = import_voice_bundle(voices_root, bundle)

    assert (voices_root / result["voice_name"] / "Default" / "1.wav").read_bytes() == b"\x01" * 5000
    assert "Default/1.wav" not in whole_reads
