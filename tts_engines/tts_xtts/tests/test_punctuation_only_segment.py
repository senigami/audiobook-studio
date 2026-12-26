"""#485: a script entry with nothing to say ("…", a bullet) becomes a 650 ms
paragraph pause instead of a missing file.

Before the fix the synthesis loop filtered every sentence of such an entry,
saved no file and emitted no [SEGMENT_SAVED], so the bake, standard and
segments job handlers (which send a whole script in one request) failed the
whole chapter on one such line.

R2: only the XTTS model and torch.load are mocked (the engine boundary); the
real _run_serve_job and synthesis loop run.
"""
from __future__ import annotations

import io
import json
import sys
import wave
from unittest.mock import MagicMock, patch

import pytest

np = pytest.importorskip("numpy")  # xtts-env only; skip in the light CI env
pytest.importorskip("torch")


def test_punctuation_only_entry_is_saved_as_paragraph_pause(tmp_path):
    import tts_engines.tts_xtts.plugin.core.xtts_inference as xtts_inference

    ref = tmp_path / "speaker_ref.pth"
    ref.write_bytes(b"fake")
    script = [
        {"id": "seg-0", "text": "Hello world.", "speaker_wav": str(ref), "save_path": str(tmp_path / "seg-0.wav")},
        {"id": "seg-1", "text": "\u2026\r\n\r\n", "speaker_wav": str(ref), "save_path": str(tmp_path / "seg-1.wav")},
        {"id": "seg-2", "text": "\u2022\t\r\n\r\n", "speaker_wav": str(ref), "save_path": str(tmp_path / "seg-2.wav")},
    ]
    script_path = tmp_path / "script.json"
    script_path.write_text(json.dumps(script))

    model = MagicMock()
    model.inference.side_effect = lambda text, **_: {"wav": np.full(2400, 0.25, dtype=np.float32)}
    tts = MagicMock()
    tts.synthesizer.split_into_sentences.side_effect = lambda p: [p]

    stderr = io.StringIO()
    latents = {"gpt_cond_latent": MagicMock(), "speaker_embedding": MagicMock()}
    with (
        patch.object(xtts_inference, "_get_torch_modules") as torch_mods,
        patch("torch.load", return_value=latents),
        patch.object(sys, "stderr", stderr),
        patch("os.path.exists", return_value=True),
    ):
        import torch  # noqa: PLC0415
        torch_mods.return_value = (torch, None)
        rc = xtts_inference._run_serve_job(
            {
                "script_json": str(script_path),
                "speaker_wav": str(ref),
                "out_path": str(tmp_path / "out.wav"),
                "language": "en",
                "task_id": "t",
            },
            tts,
            model,
            device="cpu",
        )

    assert rc == 0
    # Only the spoken line reached the model.
    assert [c.kwargs["text"] for c in model.inference.call_args_list] == ["Hello world."]
    markers = stderr.getvalue()
    for sid in ("seg-1", "seg-2"):
        path = tmp_path / f"{sid}.wav"
        assert f"[SEGMENT_SAVED] {path}" in markers
        with wave.open(str(path), "rb") as wav:
            assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (1, 2, 24000)
            assert wav.getnframes() == 24000 * 650 // 1000
            assert set(wav.readframes(wav.getnframes())) == {0}
