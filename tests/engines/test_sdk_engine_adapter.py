"""The SDK's app-adapter contract: VoiceEngineAdapter plus the request helpers.

Issue #200 Stage C. A plugin's app-side adapter satisfies a Protocol rather
than subclassing the host's BaseVoiceEngine, and calls the four PL-3 request
helpers as module-level SDK functions rather than inheriting them.

BaseVoiceEngine keeps working: its four helper attributes ARE the SDK
functions, so there is one implementation reached by two names.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from studio_plugin_sdk import VoiceEngineAdapter
from studio_plugin_sdk.engine_adapter import (
    normalize_output_format,
    resolve_cancel_check,
    resolve_on_output,
    resolve_output_path,
)
from studio_plugin_sdk.engine_errors import EngineRequestError


# The seven methods the app-adapter contract requires, written as literals.
# SDK 1.5 (plan 06 PL-5) dropped validate_environment and build_voice_asset.
_EXPECTED_PROTOCOL_METHODS = frozenset(
    {
        "hooks",
        "describe_health",
        "validate_request",
        "synthesize",
        "preview",
        "settings_schema",
        "current_settings",
    }
)

_DROPPED_IN_SDK_1_5 = ("validate_environment", "build_voice_asset")


class TestProtocolShape:
    def test_protocol_members_match_the_literal_list(self) -> None:
        """A method added to the Protocol without a row above fails here."""
        declared = {
            name
            for name, value in vars(VoiceEngineAdapter).items()
            if callable(value) and not name.startswith("_")
        }
        assert declared == _EXPECTED_PROTOCOL_METHODS

    def test_the_dropped_methods_are_not_on_the_protocol(self) -> None:
        for name in _DROPPED_IN_SDK_1_5:
            assert not hasattr(VoiceEngineAdapter, name), name

    def test_a_class_with_the_seven_methods_satisfies_it(self) -> None:
        """An engine written for SDK 1.5 defines only the seven."""

        class Current:
            def hooks(self): ...
            def describe_health(self): ...
            def validate_request(self, request): ...
            def synthesize(self, request): ...
            def preview(self, request): ...
            def settings_schema(self): ...
            def current_settings(self): ...

        assert isinstance(Current(), VoiceEngineAdapter)

    def test_a_pre_1_5_adapter_that_keeps_the_old_methods_still_satisfies_it(self) -> None:
        """Compatibility: the extracted engine repos (senigami/studio-tts-*) still
        define all nine, raising NotImplementedError from the two dropped ones.
        They must keep satisfying the Protocol with no change on their side."""

        class Legacy:
            def hooks(self): ...
            def describe_health(self): ...
            def validate_environment(self):
                raise NotImplementedError
            def validate_request(self, request): ...
            def synthesize(self, request): ...
            def preview(self, request): ...
            def settings_schema(self): ...
            def current_settings(self): ...
            def build_voice_asset(self, request):
                raise NotImplementedError

        assert isinstance(Legacy(), VoiceEngineAdapter)

    def test_a_class_missing_one_method_does_not(self) -> None:
        class MissingPreview:
            def hooks(self): ...
            def describe_health(self): ...
            def validate_request(self, request): ...
            def synthesize(self, request): ...
            def settings_schema(self): ...
            def current_settings(self): ...

        assert not isinstance(MissingPreview(), VoiceEngineAdapter)

    def test_the_old_methods_do_not_stand_in_for_a_required_one(self) -> None:
        """A pre-1.5 adapter missing a still-required method is still rejected."""

        class LegacyMissingPreview:
            def hooks(self): ...
            def describe_health(self): ...
            def validate_environment(self): ...
            def validate_request(self, request): ...
            def synthesize(self, request): ...
            def settings_schema(self): ...
            def current_settings(self): ...
            def build_voice_asset(self, request): ...

        assert not isinstance(LegacyMissingPreview(), VoiceEngineAdapter)


class TestNormalizeOutputFormat:
    def test_absent_output_format_defaults_to_wav(self) -> None:
        assert normalize_output_format({}, engine_name="XTTS") == "wav"

    def test_value_is_stripped_and_lowercased(self) -> None:
        assert normalize_output_format({"output_format": "  MP3 "}, engine_name="XTTS", allow_mp3=True) == "mp3"

    def test_empty_string_falls_back_to_wav(self) -> None:
        assert normalize_output_format({"output_format": "   "}, engine_name="XTTS") == "wav"

    def test_mp3_rejected_when_not_allowed(self) -> None:
        with pytest.raises(EngineRequestError) as excinfo:
            normalize_output_format({"output_format": "mp3"}, engine_name="XTTS")
        assert "XTTS" in str(excinfo.value)
        assert "preview" in str(excinfo.value)

    def test_unknown_format_rejected_when_mp3_allowed(self) -> None:
        with pytest.raises(EngineRequestError) as excinfo:
            normalize_output_format({"output_format": "flac"}, engine_name="Voxtral", allow_mp3=True)
        assert "Voxtral" in str(excinfo.value)
        assert "synthesis" in str(excinfo.value)


class TestResolveOutputPath:
    def test_creates_the_parent_directory(self, tmp_path: Path) -> None:
        target = tmp_path / "renders" / "chapter-01.wav"
        assert not target.parent.exists()

        resolved = resolve_output_path({"output_path": str(target)}, engine_name="XTTS")

        assert resolved == target
        assert target.parent.is_dir()

    def test_missing_output_path_rejected(self) -> None:
        with pytest.raises(EngineRequestError) as excinfo:
            resolve_output_path({}, engine_name="XTTS")
        assert "XTTS" in str(excinfo.value)


class TestResolveCallbacks:
    def test_absent_on_output_becomes_a_no_op(self) -> None:
        handler = resolve_on_output({}, engine_name="XTTS")
        assert handler("some line") is None

    def test_non_callable_on_output_rejected(self) -> None:
        with pytest.raises(EngineRequestError) as excinfo:
            resolve_on_output({"on_output": "not callable"}, engine_name="XTTS")
        assert "XTTS" in str(excinfo.value)

    def test_absent_cancel_check_never_cancels(self) -> None:
        assert resolve_cancel_check({}, engine_name="XTTS")() is False

    def test_non_callable_cancel_check_rejected(self) -> None:
        with pytest.raises(EngineRequestError) as excinfo:
            resolve_cancel_check({"cancel_check": 3}, engine_name="Voxtral")
        assert "Voxtral" in str(excinfo.value)


class TestBaseVoiceEngineSharesTheSameImplementation:
    """One implementation, two names. Not a copy that can drift."""

    @pytest.mark.parametrize(
        "attribute,sdk_function",
        [
            ("normalize_output_format", normalize_output_format),
            ("resolve_output_path", resolve_output_path),
            ("resolve_on_output", resolve_on_output),
            ("resolve_cancel_check", resolve_cancel_check),
        ],
    )
    def test_helper_is_the_sdk_function(self, attribute: str, sdk_function) -> None:
        from app.engines.voice.base import BaseVoiceEngine

        assert getattr(BaseVoiceEngine, attribute) is sdk_function

    def test_base_drops_the_stubs_removed_in_sdk_1_5(self) -> None:
        """Plan 06 PL-5: the host base class no longer carries the two stubs."""
        from app.engines.voice.base import BaseVoiceEngine

        for name in _DROPPED_IN_SDK_1_5:
            assert not hasattr(BaseVoiceEngine, name), name

    def test_subclass_call_shape_still_works(self, tmp_path: Path) -> None:
        """Existing adapters call these through self, with keyword-only engine_name."""
        from app.engines.voice.base import BaseVoiceEngine

        class Adapter(BaseVoiceEngine):
            pass

        adapter = Adapter()
        target = tmp_path / "out" / "x.wav"

        assert adapter.normalize_output_format({}, engine_name="XTTS") == "wav"
        assert adapter.resolve_output_path({"output_path": str(target)}, engine_name="XTTS") == target
        assert adapter.resolve_on_output({}, engine_name="XTTS")("line") is None
        assert adapter.resolve_cancel_check({}, engine_name="XTTS")() is False
