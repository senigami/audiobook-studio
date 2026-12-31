"""Record the public demo's sound: every sample line in each demo voice, as small MP3s.

Run with the XTTS environment, from the repo root, after the sample data changes:
    ~/xtts-env/bin/python scripts/record_demo_audio.py <folder with the unpacked demo.zip voices> [voice name]
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "frontend" / "src" / "demo" / "sampleServer"
OUT = SERVER / "audio"
DATA = SERVER / "data"
# The demo's voice names, and the bundled demo voices that speak for them.
VOICES = {
    "Warm Narrator": "Studio Narrator/Dramatic",
    "Mara Bright": "Woman/Calm",
    "Old Tom": "Old Man/Angry",
}
RATE = 24000
# No header frame or tags, so clips joined end to end still play as one file.
MP3 = ["-b:a", "32k", "-map_metadata", "-1", "-write_xing", "0", "-id3v2_version", "0"]


def clip_name(voice: str, text: str) -> str:
    return f"{voice.lower().replace(' ', '-')}-{hashlib.sha256(text.strip().encode()).hexdigest()[:10]}.mp3"


def save(path: Path, wave: np.ndarray) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
         *MP3, str(path)],
        input=wave.astype(np.float32).tobytes(), check=True,
    )


def main(voices_dir: Path, only: str | None = None) -> None:
    from TTS.api import TTS

    torch.manual_seed(7)
    model = TTS("tts_models/multilingual/multi-dataset/xtts_v2", progress_bar=False).synthesizer.tts_model
    latents = {name: torch.load(voices_dir / folder / "latent.pth", map_location="cpu", weights_only=True)
               for name, folder in VOICES.items() if only in (None, name)}
    answers = json.loads((DATA / "chapters.json").read_text())["answers"]
    waves: dict[str, np.ndarray] = {}
    clips: dict[str, dict[str, dict]] = {name: {} for name in VOICES}
    if only:
        clips.update(json.loads((OUT / "clips.json").read_text())["voices"])
    for route, answer in answers.items():
        if not route.endswith("/segments"):
            continue
        for segment in answer["segments"]:
            text = segment["text_content"].strip()
            for name, latent in latents.items():
                spoken = text.replace('"', "")

                def take() -> np.ndarray:
                    return np.asarray(model.inference(
                        text=spoken, language="en", gpt_cond_latent=latent["gpt_cond_latent"],
                        speaker_embedding=latent["speaker_embedding"], temperature=0.65, repetition_penalty=5.0,
                    )["wav"])

                # Made-up words make a take long, so keep the shortest of eight that
                # is still long enough to hold every word.
                takes = sorted((take() for _ in range(8)), key=len)
                wave = next((t for t in takes if len(t) / RATE > len(spoken) / 20), takes[-1])
                file = clip_name(name, text)
                waves[file] = wave
                clips[name][text] = {"file": file, "seconds": round(len(wave) / RATE, 2)}
                print(name, round(len(wave) / RATE, 2), text, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    for file, wave in waves.items():
        save(OUT / file, wave)
    for name, folder in VOICES.items():
        file = f"{name.lower().replace(' ', '-')}-sample.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-t", "12", "-i", str(voices_dir / folder / "sample.mp3"),
                        "-af", "afade=t=out:st=11.5:d=0.5", "-ac", "1", "-ar", str(RATE), *MP3, str(OUT / file)], check=True)
    (OUT / "clips.json").write_text(json.dumps({"version": 1, "voices": clips}, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]), *sys.argv[2:3])
