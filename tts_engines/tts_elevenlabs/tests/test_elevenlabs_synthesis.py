"""E2: synthesis writes a valid WAV from ElevenLabs' MP3 and respects the text limit."""

from __future__ import annotations

import json
import wave
from pathlib import Path

import httpx
import pytest
from elevenlabs_test_fakes import SECRET_KEY, audio_response

from studio_plugin_sdk import TTSRequest
from tts_engines.tts_elevenlabs.plugin.server.engine import ElevenLabsPlugin

VOICE = "21m00Tcm4TlvDq8ikWAM"


def _request(tmp_path: Path, text: str, **settings) -> TTSRequest:
    merged = {"elevenlabs_api_key": SECRET_KEY, "voice_asset_id": VOICE, **settings}
    return TTSRequest(text=text, output_path=str(tmp_path / "out.wav"), settings=merged)


def _wav_info(path: Path) -> tuple[int, int, int]:
    with wave.open(str(path), "rb") as w:
        return w.getnchannels(), w.getframerate(), w.getnframes()


def test_synthesis_writes_a_valid_wav_from_the_mp3_response(api, mp3_bytes, tmp_path):
    api.handler = lambda r: audio_response(mp3_bytes)

    result = ElevenLabsPlugin().synthesize(_request(tmp_path, "Hello there."))

    assert result.ok, result.error
    channels, rate, frames = _wav_info(Path(result.output_path))
    assert channels == 1 and rate == 22050 and frames > 10000
    (call,) = api.to("POST", f"/v1/text-to-speech/{VOICE}")
    assert call.headers["xi-api-key"] == SECRET_KEY
    assert call.url.params["output_format"] == "mp3_44100_128"
    assert json.loads(call.content) == {"text": "Hello there.", "model_id": "eleven_multilingual_v2"}


def test_the_chosen_model_is_sent(api, mp3_bytes, tmp_path):
    api.handler = lambda r: audio_response(mp3_bytes)

    ElevenLabsPlugin().synthesize(_request(tmp_path, "Hi.", model="eleven_turbo_v2_5"))

    (call,) = api.to("POST", f"/v1/text-to-speech/{VOICE}")
    assert json.loads(call.content)["model_id"] == "eleven_turbo_v2_5"


def test_text_over_the_manifest_limit_is_split_and_joined(api, mp3_bytes, tmp_path):
    limit = json.loads((Path(__file__).parents[1] / "manifest.json").read_text())["behavior"]["text_chunk_limit"]
    sentence = ("word " * 40).strip() + ". "
    text = (sentence * ((limit // len(sentence)) * 2 + 3)).strip()
    api.handler = lambda r: audio_response(mp3_bytes)

    result = ElevenLabsPlugin().synthesize(_request(tmp_path, text))

    assert result.ok, result.error
    sent = [json.loads(c.content)["text"] for c in api.to("POST", f"/v1/text-to-speech/{VOICE}")]
    assert len(sent) >= 3
    assert all(len(t) <= limit for t in sent)
    assert " ".join(sent) == text
    _, rate, frames = _wav_info(Path(result.output_path))
    assert frames >= int(rate * 0.9) * len(sent)


def test_a_model_limit_learned_at_verify_wins_over_the_manifest_limit(api, mp3_bytes, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/user/subscription":
            return httpx.Response(200, json={"tier": "free", "character_count": 0, "character_limit": 10000, "status": "free"})
        if request.url.path == "/v1/models":
            return httpx.Response(200, json=[
                {"model_id": "eleven_multilingual_v2", "name": "Multilingual v2", "can_do_text_to_speech": True,
                 "maximum_text_length_per_request": 120},
            ])
        return audio_response(mp3_bytes)

    api.handler = handler
    plugin = ElevenLabsPlugin()
    assert plugin.verify(_request(tmp_path, "x")).ok

    text = " ".join(["This is one sentence of moderate length."] * 12)
    result = plugin.synthesize(_request(tmp_path, text))

    assert result.ok, result.error
    sent = [json.loads(c.content)["text"] for c in api.to("POST", f"/v1/text-to-speech/{VOICE}")]
    assert len(sent) > 3 and all(len(t) <= 120 for t in sent)


def test_a_single_word_longer_than_the_limit_is_still_sent_in_pieces(api, mp3_bytes, tmp_path):
    api.handler = lambda r: audio_response(mp3_bytes)
    limit = json.loads((Path(__file__).parents[1] / "manifest.json").read_text())["behavior"]["text_chunk_limit"]

    result = ElevenLabsPlugin().synthesize(_request(tmp_path, "a" * (limit + 10)))

    assert result.ok, result.error
    sent = [json.loads(c.content)["text"] for c in api.to("POST", f"/v1/text-to-speech/{VOICE}")]
    assert len(sent) == 2 and all(len(t) <= limit for t in sent)


def test_a_voice_is_required(api, tmp_path):
    req = _request(tmp_path, "Hello.")
    req.settings.pop("voice_asset_id")

    result = ElevenLabsPlugin().synthesize(req)

    assert not result.ok
    assert "voice" in result.error.lower()
    assert api.requests == []


@pytest.mark.parametrize("voice", ["../../etc/passwd", "a/b", "voice id", "x" * 65])
def test_a_pasted_voice_id_cannot_change_the_request_path(api, tmp_path, voice):
    result = ElevenLabsPlugin().synthesize(_request(tmp_path, "Hello.", voice_asset_id=voice))

    assert not result.ok
    assert api.requests == []


def test_a_cancelled_render_leaves_no_output(api, mp3_bytes, tmp_path):
    api.handler = lambda r: audio_response(mp3_bytes)
    req = TTSRequest(
        text="Hello.",
        output_path=str(tmp_path / "out.wav"),
        settings={"elevenlabs_api_key": SECRET_KEY, "voice_asset_id": VOICE},
        cancel_check=lambda: True,
    )

    result = ElevenLabsPlugin().synthesize(req)

    assert not result.ok and result.error == "cancelled"
    assert not (tmp_path / "out.wav").exists()
    assert api.requests == []


def test_mp3_output_is_supported(api, mp3_bytes, tmp_path):
    api.handler = lambda r: audio_response(mp3_bytes)
    req = _request(tmp_path, "Hello.")
    req = TTSRequest(text=req.text, output_path=str(tmp_path / "out.mp3"), settings=req.settings)

    result = ElevenLabsPlugin().synthesize(req)

    assert result.ok, result.error
    assert (tmp_path / "out.mp3").stat().st_size > 0


def _fake_ffmpeg(monkeypatch, outputs):
    """Stand in for the ffmpeg process (the boundary): exits 0 and writes the next canned file."""
    import subprocess

    from tts_engines.tts_elevenlabs.plugin.core import implementation as impl

    queue = list(outputs)

    def run(cmd, **kwargs):
        Path(cmd[-1]).write_bytes(queue.pop(0))
        return subprocess.CompletedProcess(cmd, 0, b"", b"")

    monkeypatch.setattr(impl.subprocess, "run", run)


def _empty_wav() -> bytes:
    import io

    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(22050)
    return buf.getvalue()


BAD_CONVERSIONS = {
    "zero-length file": b"",
    "not a wav": b"this is not RIFF audio at all",
    "wav header with no audio": _empty_wav(),
}


@pytest.mark.parametrize("bad", list(BAD_CONVERSIONS))
def test_a_single_request_fails_when_the_converted_file_is_not_real_audio(api, mp3_bytes, tmp_path, monkeypatch, bad):
    api.handler = lambda r: audio_response(mp3_bytes)
    _fake_ffmpeg(monkeypatch, [BAD_CONVERSIONS[bad]])

    result = ElevenLabsPlugin().synthesize(_request(tmp_path, "Hello there."))

    assert not result.ok
    assert "could not be converted to WAV" in result.error
    assert not (tmp_path / "out.wav").exists()


def test_a_long_text_fails_when_one_converted_chunk_is_not_real_audio(api, mp3_bytes, tmp_path, monkeypatch):
    import subprocess

    limit = json.loads((Path(__file__).parents[1] / "manifest.json").read_text())["behavior"]["text_chunk_limit"]
    sentence = ("word " * 40).strip() + ". "
    text = (sentence * ((limit // len(sentence)) * 2 + 3)).strip()
    api.handler = lambda r: audio_response(mp3_bytes)

    from tts_engines.tts_elevenlabs.plugin.core import implementation as impl

    real = subprocess.run
    calls = []

    def run(cmd, **kwargs):
        calls.append(cmd)
        proc = real(cmd, **kwargs)
        if len(calls) == 2:
            Path(cmd[-1]).write_bytes(b"")
        return proc

    monkeypatch.setattr(impl.subprocess, "run", run)

    result = ElevenLabsPlugin().synthesize(_request(tmp_path, text))

    assert not result.ok and "could not be converted to WAV" in result.error
    assert not (tmp_path / "out.wav").exists()
