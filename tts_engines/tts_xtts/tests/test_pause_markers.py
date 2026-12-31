"""#486: every ';' pause marker becomes a 400 ms pause, including a trailing run.

A title such as "Chapter 1: The King of Nothing.;;" gave no pause: the loop
dropped empty parts after splitting on ';' (so a trailing run had no gap to
pause in) and filtered the ';;' sentence the splitter breaks off as having
nothing to say.

R2: the plan helper is pure; the loop test mocks only the XTTS model and
torch.load (the engine boundary) and runs the real _run_serve_job.
"""
from __future__ import annotations

import io
import json
import sys
import wave
from unittest.mock import MagicMock, patch

import pytest

from tts_engines.tts_xtts.plugin.core.xtts_inference import _pause_plan


@pytest.mark.parametrize(
    ("sentence", "plan"),
    [
        ("Chapter 1: The King of Nothing.;;", [("say", "Chapter 1: The King of Nothing."), ("pause", 2)]),
        (";;", [("pause", 2)]),
        ("; ;", [("pause", 2)]),
        (";; It was a cold day.", [("pause", 2), ("say", "It was a cold day.")]),
        (
            "The first part of it;; the second part of it.",
            [("say", "The first part of it"), ("pause", 2), ("say", "the second part of it.")],
        ),
        # A fragment under three words keeps the sentence whole (XTTS
        # hallucinates on tiny fragments); its trailing pauses still count.
        ("He paused; then spoke.;", [("say", "He paused; then spoke."), ("pause", 1)]),
        ("No markers here.", [("say", "No markers here.")]),
        ("...", []),
    ],
)
def test_pause_plan(sentence, plan):
    assert _pause_plan(sentence) == plan


def test_trailing_pause_markers_add_silence_after_the_title(tmp_path):
    np = pytest.importorskip("numpy")  # xtts-env only; skip in the light CI env
    pytest.importorskip("torch")
    import tts_engines.tts_xtts.plugin.core.xtts_inference as xtts_inference

    ref = tmp_path / "speaker_ref.pth"
    ref.write_bytes(b"fake")
    seg_path = tmp_path / "seg-0.wav"
    script = [{"id": "seg-0", "text": "Chapter 1: The King of Nothing.;;", "speaker_wav": str(ref), "save_path": str(seg_path)}]
    script_path = tmp_path / "script.json"
    script_path.write_text(json.dumps(script))

    model = MagicMock()
    model.inference.side_effect = lambda text, **_: {"wav": np.full(2400, 0.25, dtype=np.float32)}
    tts = MagicMock()
    # What Coqui's pysbd splitter does with this title.
    tts.synthesizer.split_into_sentences.side_effect = lambda p: ["Chapter 1: The King of Nothing.", ";;"]

    latents = {"gpt_cond_latent": MagicMock(), "speaker_embedding": MagicMock()}
    with (
        patch.object(xtts_inference, "_get_torch_modules") as torch_mods,
        patch("torch.load", return_value=latents),
        patch.object(sys, "stderr", io.StringIO()),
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
    assert [c.kwargs["text"] for c in model.inference.call_args_list] == ["Chapter 1: The King of Nothing."]
    with wave.open(str(seg_path), "rb") as wav:
        frames = wav.readframes(wav.getnframes())
    samples = np.frombuffer(frames, dtype=np.int16)
    # 2400 spoken samples, then 180 ms sentence gap, then 2 x 400 ms of pause.
    assert len(samples) == 2400 + 24000 * 180 // 1000 + 2 * 24000 * 400 // 1000
    assert not samples[2400:].any()
