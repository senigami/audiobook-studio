"""#641: a voice variant folder with no reference audio must fail as that, by name.

A variant folder that holds only ``profile.json`` (no WAVs, no ``latent.pth``)
used to reach coqui as ``speaker_wav=<the folder path>``: the fallback took the
latent-cache key from ``_normalize_speaker_wav_paths``, which is the folder path
when the folder has no WAVs. coqui then tried to decode a directory through
torchaudio/torchcodec, and the render failed with an FFmpeg library error that
hid the real problem.

R1: revert-checked. With the fix reverted, test_empty_variant_never_reaches_coqui
fails because ``tts.synthesizer.tts`` is called with the folder path.
R2: only the TTS model objects (the engine boundary) are mocked; the real
``_run_synthesis_loop`` and ``_normalize_speaker_wav_paths`` run.
R4: synchronous, no sleeps.
"""
from __future__ import annotations

from unittest.mock import MagicMock

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("torch")


def _make_tts():
    mock_tts = MagicMock()
    mock_tts.synthesizer.split_into_sentences.side_effect = lambda p: [p]
    mock_tts.synthesizer.tts.return_value = np.zeros(2400, dtype=np.float32)
    return mock_tts


def _run(script, vpdir, tmp_path, mock_tts):
    import tts_engines.tts_xtts.plugin.core.xtts_inference as xtts_inference
    from tts_engines.tts_xtts.plugin.core.serve_speakers import speaker_key

    xtts_inference._run_synthesis_loop(
        script,
        mock_tts,
        MagicMock(),
        "cpu",
        language="en",
        speed=1.0,
        temperature=0.75,
        repetition_penalty=2.0,
        task_id="t-641",
        out_path=str(tmp_path / "out.wav"),
        speaker_latents={speaker_key(str(vpdir), None): None},
        emit_line=lambda _line: None,
        default_voice_profile_dir=str(vpdir),
        voice_reference_error_detail=False,
    )


def _variant(tmp_path, *wav_names):
    vpdir = tmp_path / "voices" / "Male" / "Default"
    vpdir.mkdir(parents=True)
    (vpdir / "profile.json").write_text('{"variant_name": "Default", "engine": "xtts"}')
    for name in wav_names:
        (vpdir / name).write_bytes(b"RIFF")
    return vpdir


def test_empty_variant_never_reaches_coqui(tmp_path):
    vpdir = _variant(tmp_path)
    mock_tts = _make_tts()

    with pytest.raises(ValueError) as excinfo:
        _run([{"text": "Hello there.", "speaker_wav": None}], vpdir, tmp_path, mock_tts)

    mock_tts.synthesizer.tts.assert_not_called()
    message = str(excinfo.value)
    assert str(vpdir) in message
    assert "no reference audio" in message


def test_variant_with_wavs_uses_the_first_wav(tmp_path):
    vpdir = _variant(tmp_path, "2 male.wav", "1 male.wav")
    mock_tts = _make_tts()

    _run([{"text": "Hello there.", "speaker_wav": None}], vpdir, tmp_path, mock_tts)

    sent = mock_tts.synthesizer.tts.call_args.kwargs["speaker_wav"]
    assert sent == str((vpdir / "1 male.wav").resolve())
