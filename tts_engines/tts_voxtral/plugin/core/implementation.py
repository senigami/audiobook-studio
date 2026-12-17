import base64
import logging
import os
import shutil
from pathlib import Path
from typing import Any, Optional

import httpx

import subprocess

logger = logging.getLogger(__name__)

DEFAULT_VOXTRAL_MODEL = "voxtral-mini-tts-2603"
DEFAULT_MISTRAL_TTS_URL = "https://api.mistral.ai/v1/audio/speech"

# Per-process random salt used to derive a non-reversible fingerprint of the API
# key for in-memory cache invalidation only. It is never persisted or sent
# anywhere; a fresh salt on each process start is sufficient for this purpose.
_API_KEY_FINGERPRINT_SALT = os.urandom(16)


class VoxtralError(RuntimeError):
    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


def _never_cancel() -> bool:
    return False


def _noop_output(*_args) -> None:
    return None


def _convert_to_wav(in_file: Path, out_wav: Path) -> int:
    """Converts any audio file to a standard 22050Hz mono WAV."""
    cmd = ["ffmpeg", "-y", "-i", str(in_file), "-ar", "22050", "-ac", "1", str(out_wav)]
    try:
        return subprocess.run(cmd, capture_output=True, check=False, timeout=300).returncode
    except subprocess.TimeoutExpired as exc:
        # A wedged ffmpeg on malformed/hostile input must never hang the
        # synthesis call forever (BP-2). Surface this as the file's own
        # structured error rather than an unhandled exception.
        raise VoxtralError(f"Audio conversion timed out after {exc.timeout:.0f}s (ffmpeg may be stuck).") from exc


def resolve_mistral_api_key(settings: Optional[dict[str, Any]] = None) -> Optional[str]:
    # 1. Check provided settings dict (Studio 2.0 style)
    if settings:
        key = str(settings.get("mistral_api_key") or "").strip()
        if key:
            return key

    # 2. Check environment variable (Portable/Standalone style)
    return os.getenv("MISTRAL_API_KEY") or None


def resolve_voxtral_model(profile_model: Optional[str] = None, settings: Optional[dict[str, Any]] = None) -> str:
    # 1. Check profile override
    if profile_model:
        return profile_model

    # 2. Check provided settings dict
    if settings:
        model = str(settings.get("voxtral_model") or "").strip()
        if model:
            if model == "voxtral-tts":
                return DEFAULT_VOXTRAL_MODEL
            return model

    # 3. Check environment variable or fallback
    model = (
        str(os.getenv("VOXTRAL_MODEL") or DEFAULT_VOXTRAL_MODEL)
        .strip()
    ) or DEFAULT_VOXTRAL_MODEL
    if model == "voxtral-tts":
        return DEFAULT_VOXTRAL_MODEL
    return model


def resolve_mistral_tts_url() -> str:
    return str(os.getenv("MISTRAL_TTS_URL") or DEFAULT_MISTRAL_TTS_URL).strip() or DEFAULT_MISTRAL_TTS_URL


def resolve_reference_audio_path(
    profile_name: Optional[str],
    reference_sample: Optional[str] = None,
    voice_profile_dir: Optional[Path] = None,
) -> Optional[Path]:
    profile_dir = voice_profile_dir

    if not profile_dir:
        # The caller (adapter or server) must provide the directory to keep core portable.
        return None

    if not profile_dir.exists():
        return None

    if reference_sample:
        preferred = profile_dir / Path(reference_sample).name
        if preferred.exists() and preferred.is_file():
            return preferred

    raw_candidates = sorted(
        p for p in profile_dir.iterdir()
        if p.is_file() and p.suffix.lower() in {".wav", ".mp3", ".flac", ".m4a", ".ogg"}
        and p.name not in {"sample.wav", "sample.mp3"}
    )
    return raw_candidates[0] if raw_candidates else None


def _resolve_voxtral_reference_audio_path(
    *,
    pdir: Path,
    reference_sample: Optional[str],
    speaker_wavs: Optional[str],
) -> Optional[str]:
    """Helper used by app_adapter to resolve reference audio path."""
    candidates: list[Path] = []
    if reference_sample:
        sample_path = pdir / reference_sample
        candidates.append(sample_path)
        candidates.append(Path(reference_sample))
    if speaker_wavs:
        first_wav = str(speaker_wavs).split(",", 1)[0].strip()
        if first_wav:
            candidates.append(Path(first_wav))

    for candidate in candidates:
        try:
            if candidate.exists() and candidate.is_file():
                return str(candidate)
        except OSError:
            continue
    return None


def _guess_mime_type(path: Path) -> str:
    return {
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
        ".flac": "audio/flac",
        ".m4a": "audio/mp4",
        ".ogg": "audio/ogg",
    }.get(path.suffix.lower(), "application/octet-stream")


def _looks_like_wav(data: bytes) -> bool:
    return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE"


def _extract_error_message(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except Exception:
        text = response.text.strip()
        return text or f"HTTP {response.status_code}"

    if isinstance(payload, dict):
        for key in ("message", "error", "detail"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
            if isinstance(value, dict):
                nested = value.get("message") or value.get("detail")
                if isinstance(nested, str) and nested.strip():
                    return nested.strip()

    return f"HTTP {response.status_code}"


def _extract_audio_bytes(response: httpx.Response) -> bytes:
    content_type = (response.headers.get("content-type") or "").lower()
    if response.status_code >= 400:
        raise VoxtralError(_extract_error_message(response), status_code=response.status_code)

    if "application/json" in content_type:
        try:
            payload = response.json()
        except Exception as exc:
            raise VoxtralError("Voxtral returned JSON that could not be parsed.") from exc

        if isinstance(payload, dict):
            for key in ("audio_data", "audio_base64", "b64_json", "audio"):
                value = payload.get(key)
                if isinstance(value, str) and value.strip():
                    try:
                        return base64.b64decode(value)
                    except Exception as exc:
                        raise VoxtralError("Voxtral returned invalid audio payload.") from exc

            data = payload.get("data")
            if isinstance(data, list):
                for item in data:
                    if not isinstance(item, dict):
                        continue
                    for key in ("audio_data", "audio_base64", "b64_json", "audio"):
                        value = item.get(key)
                        if isinstance(value, str) and value.strip():
                            try:
                                return base64.b64decode(value)
                            except Exception as exc:
                                raise VoxtralError("Voxtral returned invalid audio payload.") from exc

        raise VoxtralError("Voxtral returned JSON without audio content.")

    if not response.content:
        raise VoxtralError("Voxtral returned an empty audio response.")
    return response.content


_SHAPE_REJECTED_STATUSES = {400, 422}

_ACCOUNT_ERROR_HINTS = {
    401: "Mistral did not accept the API key. Check the key on the Engines page.",
    402: "Your Mistral account needs billing set up (a subscription or an API budget) in the Mistral console before Voxtral can speak.",
    403: "Mistral refused the request for this API key. Check the key and its permissions on the Engines page.",
    429: "Mistral is rate limiting this key. Try again in a minute.",
}


def _explain_account_error(exc: VoxtralError) -> VoxtralError:
    hint = _ACCOUNT_ERROR_HINTS.get(exc.status_code or 0)
    if not hint:
        return exc
    return VoxtralError(f"{hint} (Mistral said: {exc})", status_code=exc.status_code)


def _request_payload_variants(text: str, model: str) -> list[dict]:
    return [
        {"model": model, "input": text, "response_format": "wav"},
        {"model": model, "text": text, "response_format": "wav"},
        {"model": model, "input": text},
        {"model": model, "text": text},
    ]


def voxtral_generate(
    text: str,
    out_wav: Path,
    on_output=None,
    cancel_check=None,
    profile_name: Optional[str] = None,
    voice_id: Optional[str] = None,
    model: Optional[str] = None,
    reference_sample: Optional[str] = None,
    task_id: Optional[str] = None,
    voice_profile_dir: Optional[Path] = None,
    settings: Optional[dict[str, Any]] = None,
) -> int:
    on_output = on_output or _noop_output
    cancel_check = cancel_check or _never_cancel

    if cancel_check():
        return 1

    api_key = resolve_mistral_api_key(settings)
    if not api_key:
        raise VoxtralError("Missing Mistral API key. Set MISTRAL_API_KEY or save mistral_api_key in settings.")

    model_name = resolve_voxtral_model(model, settings)
    endpoint = resolve_mistral_tts_url()
    clean_voice_id = str(voice_id or "").strip() or None
    ref_audio_path = (
        None
        if clean_voice_id
        else resolve_reference_audio_path(
            profile_name, reference_sample, voice_profile_dir=voice_profile_dir
        )
    )

    if not clean_voice_id and ref_audio_path is None:
        raise VoxtralError("No Voxtral voice_id or reference sample is available for this voice profile.")

    out_wav.parent.mkdir(parents=True, exist_ok=True)

    start_marker = "[START_SYNTHESIS]"
    if task_id:
        start_marker = f"[START_SYNTHESIS] {task_id}"
    on_output(f"{start_marker}\n")
    on_output(f"Submitting Voxtral synthesis request using model '{model_name}'.\n")
    if clean_voice_id:
        on_output(f"Using saved Voxtral voice ID for {profile_name or 'voice'}.\n")
    elif ref_audio_path:
        on_output(f"Using reference audio {ref_audio_path.name} for {profile_name or 'voice'}.\n")

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }

    last_error: Optional[VoxtralError] = None
    for payload in _request_payload_variants(text, model_name):
        if cancel_check():
            return 1

        request_payload = dict(payload)
        if clean_voice_id:
            request_payload["voice_id"] = clean_voice_id
        elif ref_audio_path:
            request_payload["ref_audio"] = base64.b64encode(ref_audio_path.read_bytes()).decode("ascii")

        try:
            with httpx.Client(timeout=httpx.Timeout(180.0, connect=20.0)) as client:
                response = client.post(endpoint, headers=headers, json=request_payload)
            audio_bytes = _extract_audio_bytes(response)
        except VoxtralError as exc:
            # Only a rejected request shape is worth retrying with the next one.
            # Anything else (billing, key, rate limit, server error) would be
            # masked by a later shape's 422, so stop and report it as is.
            if exc.status_code in _SHAPE_REJECTED_STATUSES:
                last_error = exc
                continue
            raise _explain_account_error(exc) from exc
        except httpx.HTTPError as exc:
            raise VoxtralError(f"Could not reach Mistral API: {exc}") from exc

        tmp_audio = out_wav.with_suffix(".voxtral.tmp")
        tmp_audio.write_bytes(audio_bytes)
        try:
            if _looks_like_wav(audio_bytes):
                shutil.move(str(tmp_audio), str(out_wav))
                on_output(f"Saved Voxtral audio to {out_wav.name}.\n")
                return 0

            rc = _convert_to_wav(in_file=tmp_audio, out_wav=out_wav)
            if rc != 0 or not out_wav.exists():
                raise VoxtralError("Voxtral audio was returned in an unsupported format.")
            on_output(f"Normalized Voxtral audio to {out_wav.name}.\n")
            return 0
        finally:
            try:
                if tmp_audio.exists():
                    tmp_audio.unlink()
            except FileNotFoundError:
                pass

    raise last_error or VoxtralError("Voxtral synthesis failed before any audio was returned.")


_models_cache: dict[str, Any] = {"data": [], "timestamp": 0.0, "api_key_hash": ""}


def list_mistral_models(
    settings: Optional[dict[str, Any]] = None,
    strict: bool = False,
) -> list[str]:
    """Fetch the list of available TTS models from Mistral AI.

    Requires a valid API key. Returns a subset of models filtered for TTS relevance.
    Results are cached for 5 minutes to avoid redundant API calls and 401 spam.
    """
    import time
    import hashlib

    api_key = resolve_mistral_api_key(settings=settings)
    if not api_key:
        return []

    # Derive a non-reversible fingerprint to detect key changes for caching.
    # Use a slow KDF (PBKDF2) rather than a fast hash since the input is secret.
    key_hash = hashlib.pbkdf2_hmac(
        "sha256", api_key.encode(), _API_KEY_FINGERPRINT_SALT, 100_000
    ).hex()
    now = time.time()

    global _models_cache
    if _models_cache["data"] and _models_cache["api_key_hash"] == key_hash and (now - _models_cache["timestamp"]) < 300:
        return _models_cache["data"]

    try:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Accept": "application/json",
        }
        with httpx.Client(timeout=10.0) as client:
            response = client.get("https://api.mistral.ai/v1/models", headers=headers)

        if response.status_code != 200:
            if response.status_code == 401:
                logger.debug("Mistral API key is invalid or expired (401).")
            else:
                logger.warning(f"Mistral model list failed: {response.status_code}")

            if strict:
                raise VoxtralError(_extract_error_message(response), status_code=response.status_code)

            # Cache the failure briefly (1 minute) to avoid spamming
            fallbacks = ["mistral-tts-latest", "mistral-tts-1", "mistral-tts-1-hd", DEFAULT_VOXTRAL_MODEL]
            _models_cache = {
                "data": fallbacks,
                "timestamp": now - 240, # Expire in 60s
                "api_key_hash": key_hash
            }
            return fallbacks

        data = response.json()
        models = [m["id"] for m in data.get("data", []) if "tts" in m["id"].lower() or "audio" in m["id"].lower() or "voxtral" in m["id"].lower()]
        result = sorted(models) if models else ["mistral-tts-latest", "mistral-tts-1", "mistral-tts-1-hd", DEFAULT_VOXTRAL_MODEL]

        _models_cache = {
            "data": result,
            "timestamp": now,
            "api_key_hash": key_hash
        }
        return result
    except Exception as exc:
        logger.warning(f"Could not list Mistral models: {exc}")
        return []
