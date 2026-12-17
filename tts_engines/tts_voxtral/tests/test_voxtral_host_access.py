"""Every host service Voxtral uses goes through the plugin context.

The context is the boundary, so it is the one thing replaced here; the plugin's
own aliases, handlers and adapter run for real.
"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from studio_plugin_sdk import EngineManifestModel, VoiceEngineAdapter
from tts_engines.tts_voxtral.plugin.studio import app_adapter, bake, handler, segments


def _ctx_for(module) -> MagicMock:
    ctx = MagicMock()
    patcher = patch.object(module, "_get_ctx", return_value=ctx)
    patcher.start()
    return ctx


@pytest.fixture(autouse=True)
def _stop_patches():
    yield
    patch.stopall()


class TestHandlerAliases:
    def test_update_job_forwards_skip_flags_and_broadcast(self):
        ctx = _ctx_for(handler)
        handler.update_job("j1", force_broadcast=True, status="running", skip_job_updated=True)
        ctx.update_job_fields.assert_called_once_with("j1", broadcast=True, status="running", skip_job_updated=True)

    def test_chapter_dir_is_a_path_resolved_with_the_callers_project(self):
        ctx = _ctx_for(handler)
        ctx.get_chapter_dir.return_value = "/proj/chap"
        assert handler.get_chapter_dir("p1", "c1") == Path("/proj/chap")
        ctx.get_chapter_dir.assert_called_once_with("c1", project_id="p1")

    def test_voice_settings_and_lexicon_come_from_the_context(self):
        ctx = _ctx_for(handler)
        ctx.get_voice_settings.return_value = {"model": "m"}
        ctx.get_lexicon.return_value = [{"word": "SQL", "replacement": "sequel"}]
        assert handler.get_speaker_settings("VoiceA") == {"model": "m"}
        assert handler.get_project_lexicon("p1") == [{"word": "SQL", "replacement": "sequel"}]
        assert handler.apply_project_lexicon("SQL", handler.get_project_lexicon("p1")) == "sequel"

    def test_bridge_error_is_the_hosts_root_class(self):
        from studio_plugin_sdk.engine_errors import EngineBridgeError

        assert handler._get_bridge_error() is EngineBridgeError

    def test_chapter_text_joins_non_empty_segments_in_order(self):
        ctx = _ctx_for(handler)
        ctx.get_chapter_segments.return_value = [
            {"text_content": " One. "},
            {"text_content": None},
            {"text_content": "  "},
            {"text_content": "Two."},
        ]
        assert handler._chapter_text_from_segments("c1") == "One. Two."

    @pytest.mark.parametrize(
        ("profiles", "expected"),
        [
            (["A", "A"], False),
            (["A", "B"], True),
            ([None, "A"], False),  # a segment with no character falls back to the job's profile "A"
            ([None, "B"], True),
            ([], False),
        ],
    )
    def test_multiple_profile_detection(self, profiles, expected):
        ctx = _ctx_for(handler)
        ctx.get_chapter_segments.return_value = [{"character_speaker_profile_name": p} for p in profiles]
        job = SimpleNamespace(chapter_id="c1", speaker_profile="A")
        assert handler._chapter_uses_multiple_profiles(job) is expected

    def test_no_chapter_means_single_profile(self):
        ctx = _ctx_for(handler)
        assert handler._chapter_uses_multiple_profiles(SimpleNamespace(chapter_id=None, speaker_profile="A")) is False
        ctx.get_chapter_segments.assert_not_called()


class TestBakeAliases:
    def test_stitch_passes_string_paths_and_working_dir(self):
        ctx = _ctx_for(bake)
        ctx.stitch_segments.return_value = 0
        assert bake.stitch_segments(Path("/p"), [Path("/p/a.wav")], Path("/p/c.wav"), print, lambda: False) == 0
        never = lambda: False  # noqa: E731
        bake.stitch_segments(Path("/p"), [Path("/p/a.wav")], Path("/p/c.wav"), print, never)
        ctx.stitch_segments.assert_called_with(["/p/a.wav"], "/p/c.wav", pdir="/p", on_output=print, cancel_check=never)

    def test_queue_item_keeps_positional_status(self):
        ctx = _ctx_for(bake)
        bake.update_queue_item("j1", "done", audio_length_seconds=3.0, output_file="c.wav")
        ctx.update_queue_item.assert_called_once_with("j1", status="done", audio_length_seconds=3.0, output_file="c.wav")

    def test_duration_takes_a_path_and_asks_with_a_string(self):
        ctx = _ctx_for(bake)
        ctx.get_audio_duration.return_value = 4.5
        assert bake.get_audio_duration(Path("/p/c.wav")) == 4.5
        ctx.get_audio_duration.assert_called_once_with("/p/c.wav")


class TestSegmentsAliases:
    def test_segment_reads_and_writes_use_the_context(self):
        ctx = _ctx_for(segments)
        ctx.get_chapter_segments.return_value = [{"id": "s1"}]
        assert segments.get_chapter_segments("c1") == [{"id": "s1"}]
        segments.update_segment("s1", audio_status="done")
        ctx.update_segment.assert_called_once_with("s1", audio_status="done")

    def test_bridge_call_goes_through_the_context(self):
        ctx = _ctx_for(segments)
        ctx.generate_via_bridge.return_value = 0
        assert segments.generate_via_bridge(engine="voxtral", text="x") == 0
        ctx.generate_via_bridge.assert_called_once_with(engine="voxtral", text="x")


def _adapter() -> app_adapter.VoxtralVoiceEngine:
    manifest = EngineManifestModel(engine_id="voxtral", display_name="Voxtral", phase="built-in", module_path="interface")
    return app_adapter.VoxtralVoiceEngine(manifest=manifest)


class TestAdapterHostAccess:
    def test_adapter_satisfies_the_sdk_protocol_without_a_host_base_class(self):
        engine = _adapter()
        assert isinstance(engine, VoiceEngineAdapter)
        assert type(engine).__mro__ == (app_adapter.VoxtralVoiceEngine, object)

    def test_api_key_and_model_are_read_with_scoped_settings_calls(self):
        ctx = _ctx_for(app_adapter)
        ctx.get_setting.side_effect = lambda name, default=None: {
            "mistral_api_key": "k",
            "voxtral_model": "voxtral-x",
        }.get(name, default)
        with patch.dict("os.environ", {}, clear=False):
            assert app_adapter.resolve_mistral_api_key() == "k"
            assert app_adapter.resolve_voxtral_model() == "voxtral-x"
        asked = {c.args[0] for c in ctx.get_setting.call_args_list}
        assert asked <= {"mistral_api_key", "voxtral_model"}

    def test_current_settings_reads_enabled_flag_key_and_model(self):
        ctx = _ctx_for(app_adapter)
        ctx.get_setting.side_effect = lambda name, default=None: {
            "enabled_plugins": {"voxtral": True},
            "mistral_api_key": "k",
            "voxtral_model": "m",
        }.get(name, default)
        assert _adapter().current_settings() == {"enabled": True, "mistral_api_key": "k", "voxtral_model": "m"}

    def test_voice_id_comes_from_the_speaker_settings(self):
        ctx = _ctx_for(app_adapter)
        ctx.get_voice_settings.return_value = {"voxtral_voice_id": "vid"}
        hooks = app_adapter.VoxtralProcessingHooks()
        assert hooks.select_voice("VoiceA", {}) == "vid"
        ctx.get_voice_settings.side_effect = RuntimeError("no profile")
        assert hooks.select_voice("VoiceA", {}) is None

    def test_reference_audio_is_resolved_from_the_profiles_wavs(self, tmp_path):
        wav = tmp_path / "a.wav"
        wav.write_bytes(b"x")
        ctx = _ctx_for(app_adapter)
        ctx.get_speaker_wavs.return_value = [str(wav)]
        ctx.get_setting.return_value = "voxtral-x"
        request = {"voice_profile_id": "VoiceA", "output_path": str(tmp_path / "out.wav")}
        app_adapter.VoxtralProcessingHooks().preprocess_request(request)
        assert request["reference_audio_path"] == str(wav)
        assert request["voxtral_model"] == "voxtral-x"

    def test_mp3_output_is_converted_through_the_context(self, tmp_path):
        ctx = _ctx_for(app_adapter)

        def fake_to_mp3(in_wav, out_mp3, on_output=None, cancel_check=None):
            Path(out_mp3).write_bytes(b"mp3")
            return 0

        ctx.wav_to_mp3.side_effect = fake_to_mp3
        out = tmp_path / "out.mp3"

        def fake_generate(**kwargs):
            Path(kwargs["out_wav"]).write_bytes(b"wav")
            return 0

        request = {
            "voice_profile_id": "VoiceA",
            "script_text": "Hello",
            "output_path": str(out),
            "output_format": "mp3",
            "voice_asset_id": "asset",
        }
        with patch.object(app_adapter, "voxtral_generate", side_effect=fake_generate):
            result = _adapter().synthesize(request)
        assert result["audio_format"] == "mp3"
        assert out.read_bytes() == b"mp3"
        assert ctx.wav_to_mp3.call_args.args[1] == str(out)
