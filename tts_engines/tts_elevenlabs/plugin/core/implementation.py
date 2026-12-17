"""ElevenLabs HTTP calls, error wording, text splitting and audio conversion.

Standard library plus httpx only: nothing here may import the Studio host, so
the plugin can live in its own repo.
"""

from __future__ import annotations

import json
import logging
import re
import shutil
import subprocess
import tempfile
import wave
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Optional

import httpx

logger = logging.getLogger(__name__)

API_BASE = "https://api.elevenlabs.io"
DEFAULT_MODEL = "eleven_multilingual_v2"
# 44.1 kHz MP3 is allowed on the free plan; PCM/WAV output needs a Pro plan.
OUTPUT_FORMAT = "mp3_44100_128"
FALLBACK_CHUNK_LIMIT = 2500
VOICE_PAGE_SIZE = 100
# Bounds a server that keeps saying has_more, so listing voices always ends.
MAX_VOICE_PAGES = 20

_VOICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_MODEL_ID_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
_HTTP_TIMEOUT = httpx.Timeout(180.0, connect=20.0)


class ElevenLabsError(RuntimeError):
    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


def _never_cancel() -> bool:
    return False


def _noop_output(*_args: Any) -> None:
    return None


def resolve_api_key(settings: Optional[dict[str, Any]] = None) -> Optional[str]:
    # Settings only: an ambient environment variable must never turn a check or a test into a billed call.
    key = str((settings or {}).get("elevenlabs_api_key") or "").strip()
    return key or None


def resolve_model(settings: Optional[dict[str, Any]] = None) -> str:
    model = str((settings or {}).get("model") or "").strip() or DEFAULT_MODEL
    if not _MODEL_ID_RE.match(model):
        raise ElevenLabsError("That ElevenLabs model name is not valid. Pick one on the Engines page.")
    return model


def validate_voice_id(voice_id: Optional[str]) -> str:
    clean = str(voice_id or "").strip()
    if not clean:
        raise ElevenLabsError("Choose an ElevenLabs voice for this voice profile in Voice Lab.")
    if not _VOICE_ID_RE.match(clean):
        raise ElevenLabsError("That does not look like an ElevenLabs voice id. Pick a voice in Voice Lab.")
    return clean


# ---------------------------------------------------------------------------
# Error wording
# ---------------------------------------------------------------------------

_QUOTA_HINT = (
    "You have reached your ElevenLabs character limit for this period. "
    "Wait for it to reset or upgrade your plan on the ElevenLabs site."
)
_PERMISSION_HINT = (
    "ElevenLabs says this API key lacks a permission it needs. "
    "Edit the key on the ElevenLabs site to allow text to speech, voices and user access."
)
_ACCOUNT_ERROR_HINTS = {
    401: "ElevenLabs did not accept the API key. Check the key on the Engines page.",
    402: (
        "Your ElevenLabs account has reached its character limit or needs a paid plan. "
        "Check your plan on the ElevenLabs site."
    ),
    403: "ElevenLabs refused the request for this API key. Check the key and its permissions on the Engines page.",
    404: "ElevenLabs could not find that voice. Pick another voice in Voice Lab.",
    429: "ElevenLabs is rate limiting this key. Try again in a minute.",
}


def _scrub(text: str, api_key: Optional[str]) -> str:
    return text.replace(api_key, "***") if api_key else text


def _parse_error(response: httpx.Response) -> tuple[str, str]:
    """Return (status word, message) from ElevenLabs' error body, whichever shape it used."""
    try:
        payload = response.json()
    except Exception:
        payload = None
    status_word = ""
    message = ""
    detail = payload.get("detail") if isinstance(payload, dict) else None
    if isinstance(detail, dict):
        status_word = str(detail.get("status") or "")
        message = str(detail.get("message") or "")
    elif isinstance(detail, str):
        message = detail
    elif isinstance(detail, list):
        message = "; ".join(str(i["msg"]) for i in detail if isinstance(i, dict) and i.get("msg"))
    if not message and isinstance(payload, dict):
        message = str(payload.get("message") or payload.get("error") or "")
    if not message and payload is None:
        message = (response.text or "").strip()[:300]
    return status_word, message.strip()


def error_from_response(response: httpx.Response, api_key: Optional[str]) -> ElevenLabsError:
    status_word, server_text = _parse_error(response)
    server_text = _scrub(server_text, api_key)
    code = response.status_code
    # ElevenLabs reports an exhausted quota and a missing permission under the
    # 401 code too, so the status word decides before the HTTP code does.
    hint = {"quota_exceeded": _QUOTA_HINT, "missing_permissions": _PERMISSION_HINT}.get(status_word) or _ACCOUNT_ERROR_HINTS.get(code)
    if hint:
        message = f"{hint} (ElevenLabs said: {server_text})" if server_text else hint
    else:
        message = server_text or f"ElevenLabs returned HTTP {code}."
    return ElevenLabsError(message, status_code=code)


def _request(
    method: str,
    path: str,
    *,
    api_key: str,
    params: Optional[dict[str, Any]] = None,
    json_body: Optional[dict[str, Any]] = None,
    accept: str = "application/json",
) -> httpx.Response:
    headers = {"xi-api-key": api_key, "Accept": accept}
    try:
        with httpx.Client(timeout=_HTTP_TIMEOUT) as client:
            response = client.request(method, f"{API_BASE}{path}", headers=headers, params=params, json=json_body)
    except httpx.HTTPError as exc:
        raise ElevenLabsError(f"Could not reach ElevenLabs: {_scrub(str(exc), api_key)}") from exc
    if response.status_code >= 400:
        raise error_from_response(response, api_key)
    return response


# ---------------------------------------------------------------------------
# Account, models, voices
# ---------------------------------------------------------------------------

def get_subscription(api_key: str) -> dict[str, Any]:
    data = _request("GET", "/v1/user/subscription", api_key=api_key).json()
    return data if isinstance(data, dict) else {}


_model_limits: dict[str, Optional[int]] = {}


def forget_models() -> None:
    _model_limits.clear()


def known_model_ids() -> list[str]:
    return list(_model_limits)


def fetch_models(api_key: str) -> list[str]:
    """Learn which models the key can speak with and each one's request size limit."""
    data = _request("GET", "/v1/models", api_key=api_key).json()
    found: dict[str, Optional[int]] = {}
    for item in data if isinstance(data, list) else []:
        if not isinstance(item, dict) or not item.get("model_id") or item.get("can_do_text_to_speech") is False:
            continue
        limit = item.get("maximum_text_length_per_request")
        found[str(item["model_id"])] = limit if isinstance(limit, int) and limit > 0 else None
    if found:
        _model_limits.clear()
        _model_limits.update(found)
    return list(found)


@lru_cache(maxsize=1)
def _manifest_chunk_limit() -> int:
    try:
        manifest = json.loads((Path(__file__).parents[2] / "manifest.json").read_text(encoding="utf-8"))
        limit = int(manifest["behavior"]["text_chunk_limit"])
    except Exception:
        return FALLBACK_CHUNK_LIMIT
    return limit if limit > 0 else FALLBACK_CHUNK_LIMIT


def chunk_limit(model: str) -> int:
    """The model's own request limit when verify learned it, else the manifest's conservative one."""
    return _model_limits.get(model) or _manifest_chunk_limit()


def _normalize_voice(raw: Any) -> Optional[dict[str, Any]]:
    if not isinstance(raw, dict) or not raw.get("voice_id"):
        return None
    labels = raw.get("labels") if isinstance(raw.get("labels"), dict) else {}
    return {
        "id": str(raw["voice_id"]),
        "name": str(raw.get("name") or raw["voice_id"]),
        "labels": {str(k): str(v) for k, v in labels.items()},
        "preview_url": raw.get("preview_url") or None,
        "category": str(raw.get("category") or ""),
    }


def list_voices(api_key: str) -> list[dict[str, Any]]:
    voices: list[dict[str, Any]] = []
    token: Optional[str] = None
    for _ in range(MAX_VOICE_PAGES):
        params: dict[str, Any] = {"page_size": VOICE_PAGE_SIZE}
        if token:
            params["next_page_token"] = token
        data = _request("GET", "/v2/voices", api_key=api_key, params=params).json()
        if not isinstance(data, dict):
            break
        voices.extend(v for v in (_normalize_voice(raw) for raw in data.get("voices") or []) if v)
        token = data.get("next_page_token")
        if not data.get("has_more") or not token:
            break
    return voices


def pick_test_voice(voices: list[dict[str, Any]]) -> Optional[dict[str, Any]]:
    for voice in voices:
        if voice.get("category") == "premade":
            return voice
    return voices[0] if voices else None


# ---------------------------------------------------------------------------
# Text splitting and audio
# ---------------------------------------------------------------------------

def _hard_split(text: str, limit: int) -> list[str]:
    if len(text) <= limit:
        return [text]
    pieces: list[str] = []
    current = ""
    for word in text.split():
        while len(word) > limit:
            if current:
                pieces.append(current)
                current = ""
            pieces.append(word[:limit])
            word = word[limit:]
        if current and len(current) + 1 + len(word) > limit:
            pieces.append(current)
            current = word
        else:
            current = f"{current} {word}" if current else word
    if current:
        pieces.append(current)
    return pieces


def split_text(text: str, limit: int) -> list[str]:
    """Pack whole sentences into chunks of at most ``limit`` characters."""
    text = text.strip()
    if len(text) <= limit:
        return [text]
    chunks: list[str] = []
    current = ""
    for sentence in re.split(r"(?<=[.!?])\s+", text):
        for piece in _hard_split(sentence, limit):
            if current and len(current) + 1 + len(piece) > limit:
                chunks.append(current)
                current = piece
            else:
                current = f"{current} {piece}" if current else piece
    if current:
        chunks.append(current)
    return chunks


def _convert_to_wav(in_file: Path, out_wav: Path) -> None:
    """Converts ElevenLabs' MP3 to the 22050 Hz mono WAV the other bundled engines write."""
    cmd = ["ffmpeg", "-y", "-i", str(in_file), "-ar", "22050", "-ac", "1", str(out_wav)]
    try:
        proc = subprocess.run(cmd, capture_output=True, check=False, timeout=300)
    except FileNotFoundError as exc:
        raise ElevenLabsError("ffmpeg was not found. Install ffmpeg so Studio can convert ElevenLabs audio.") from exc
    except subprocess.TimeoutExpired as exc:
        raise ElevenLabsError(f"Audio conversion timed out after {exc.timeout:.0f}s (ffmpeg may be stuck).") from exc
    if proc.returncode != 0:
        raise ElevenLabsError("ElevenLabs returned audio that could not be converted to WAV.")
    validate_wav(out_wav)


def validate_wav(path: Path) -> None:
    """Refuse anything that is not a WAV with audio in it: a zero exit and a file on disk prove neither."""
    try:
        with wave.open(str(path), "rb") as w:
            ok = w.getnframes() > 0 and w.getframerate() > 0
    except (wave.Error, EOFError, OSError):
        ok = False
    if not ok:
        raise ElevenLabsError("ElevenLabs returned audio that could not be converted to WAV.")


def _join_wavs(parts: list[Path], out_wav: Path) -> None:
    with wave.open(str(parts[0]), "rb") as first:
        params = first.getparams()
    with wave.open(str(out_wav), "wb") as out:
        out.setparams(params)
        for part in parts:
            with wave.open(str(part), "rb") as src:
                if src.getparams()[:3] != params[:3]:
                    raise ElevenLabsError("ElevenLabs returned audio in mixed formats.")
                out.writeframes(src.readframes(src.getnframes()))


def synthesize_chunk(text: str, voice_id: str, model: str, api_key: str) -> bytes:
    response = _request(
        "POST",
        f"/v1/text-to-speech/{voice_id}",
        api_key=api_key,
        params={"output_format": OUTPUT_FORMAT},
        json_body={"text": text, "model_id": model},
        accept="audio/mpeg",
    )
    if not response.content:
        raise ElevenLabsError("ElevenLabs returned an empty audio response.")
    return response.content


def elevenlabs_generate(
    text: str,
    out_wav: Path,
    *,
    voice_id: Optional[str],
    settings: Optional[dict[str, Any]] = None,
    on_output: Optional[Callable[[str], None]] = None,
    cancel_check: Optional[Callable[[], bool]] = None,
) -> int:
    """Write ``text`` spoken by ``voice_id`` to ``out_wav``. Returns 1 when cancelled, else 0."""
    on_output = on_output or _noop_output
    cancel_check = cancel_check or _never_cancel

    api_key = resolve_api_key(settings)
    if not api_key:
        raise ElevenLabsError("Missing ElevenLabs API key. Save elevenlabs_api_key in engine settings.")
    voice = validate_voice_id(voice_id)
    model = resolve_model(settings)
    chunks = split_text(text, chunk_limit(model))

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    on_output(f"Submitting {len(chunks)} ElevenLabs request(s) using model '{model}'.\n")
    with tempfile.TemporaryDirectory(prefix="elevenlabs_", dir=out_wav.parent) as scratch:
        parts: list[Path] = []
        for index, chunk in enumerate(chunks):
            if cancel_check():
                return 1
            mp3 = Path(scratch) / f"part{index}.mp3"
            mp3.write_bytes(synthesize_chunk(chunk, voice, model, api_key))
            wav = Path(scratch) / f"part{index}.wav"
            _convert_to_wav(mp3, wav)
            parts.append(wav)
        if cancel_check():
            return 1
        staged = Path(scratch) / "joined.wav"
        if len(parts) == 1:
            shutil.move(str(parts[0]), staged)
        else:
            _join_wavs(parts, staged)
        validate_wav(staged)
        # Moved last so a failure or cancel never leaves a partial file at the output path.
        shutil.move(str(staged), out_wav)
    on_output(f"Saved ElevenLabs audio to {out_wav.name}.\n")
    return 0
