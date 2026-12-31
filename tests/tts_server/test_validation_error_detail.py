"""422 validation, missing-sample and 503 responses carry a stable code, a fixed
message and a correlation id, never engine, exception or filesystem text.

Same contract as /synthesize failures (security.md Status Payload Rule): the full
text goes to the server log under the same correlation id.
"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

from app.engines.tts_client import TtsServerResponseError, _raise_for_status
from tests.tts_server.test_server_concurrency import _make_verified_plugin, _NoopHooks

LEAKY_PATHS = [
    r"C:\Users\Jane Doe\My Books\secret sample.wav",
    r"\\fileserver\share\private\voice.wav",
    "./voices/secret_voice/sample.wav",
]
LEAK_MARKERS = ["Jane", "Doe", "fileserver", "private", "secret", "voices/", "sample.wav", "voice.wav"]


class _Engine:
    def __init__(self, check_request_result=(True, "OK")):
        self._check = check_request_result

    def check_env(self): return True, "OK"
    def hooks(self): return _NoopHooks()
    def check_request(self, req):
        # Mirrors the shipped engines: the message embeds the request's path.
        if callable(self._check):
            return self._check(req)
        return self._check
    def synthesize(self, req): raise AssertionError("must not run after a failed validation")
    def preview(self, req): raise AssertionError("must not run after a failed validation")
    def check_output(self, req, res): return True, "OK"


def _missing_sample_check(req):
    if req.voice_ref and not Path(req.voice_ref).is_file():
        return False, f"voice_ref path does not exist: {req.voice_ref}"
    return True, "OK"


def _call(tmp_path: Path, route: str, *, engine, extra=None, plugin_overrides=None, status="ready"):
    from app.tts_server.server import app
    from httpx import ASGITransport, AsyncClient

    plugin = _make_verified_plugin("mock_val", engine, tmp_path / "tts_mock_val")
    for key, value in (plugin_overrides or {}).items():
        setattr(plugin, key, value)

    async def _run():
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.server.load_settings", return_value={}), \
             patch("app.tts_server.server._engine_readiness_status", return_value=status):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as client:
                return await client.post(
                    route,
                    json={"engine_id": "mock_val", "text": "Hello", "output_path": str(tmp_path / "o.wav"), **(extra or {})},
                )

    return asyncio.run(_run())


def _assert_coded(resp, status_code, code):
    assert resp.status_code == status_code
    detail = resp.json()["detail"]
    assert set(detail) == {"code", "message", "correlation_id"}
    assert detail["code"] == code
    assert detail["correlation_id"]
    return detail


def _one_record_with(caplog, cid):
    carrying = [r for r in caplog.records if cid in r.getMessage()]
    assert len(carrying) == 1
    return carrying[0]


@pytest.mark.parametrize("route", ["/synthesize", "/preview"])
@pytest.mark.parametrize("message", ["bad text boom", "text must not be empty. engine=secret_engine"])
def test_validation_failure_is_coded_and_message_is_logged(tmp_path, caplog, route, message):
    with caplog.at_level(logging.ERROR, logger="app.tts_server.server"):
        resp = _call(tmp_path, route, engine=_Engine((False, message)))
    detail = _assert_coded(resp, 422, "request_validation_failed")
    assert detail["message"] == "The synthesis request failed validation."
    assert "boom" not in resp.text and "secret_engine" not in resp.text
    assert message in _one_record_with(caplog, detail["correlation_id"]).getMessage()


@pytest.mark.parametrize("route", ["/synthesize", "/preview"])
@pytest.mark.parametrize("path", LEAKY_PATHS)
def test_missing_voice_sample_never_leaks_the_path(tmp_path, caplog, route, path):
    with caplog.at_level(logging.ERROR, logger="app.tts_server.server"):
        resp = _call(tmp_path, route, engine=_Engine(_missing_sample_check), extra={"voice_ref": path})
    detail = _assert_coded(resp, 422, "voice_sample_missing")
    assert detail["message"] == "The voice sample for this request could not be found."
    for marker in LEAK_MARKERS:
        assert marker not in resp.text
    assert path in _one_record_with(caplog, detail["correlation_id"]).getMessage()


@pytest.mark.parametrize("path", LEAKY_PATHS)
def test_missing_sample_reaches_job_message_without_the_path(tmp_path, path):
    from app.engines.bridge_remote import RemoteBridgeHandler
    from app.engines.tts_client import TtsClient
    from app.orchestration.tasks.api_synthesis import ApiSynthesisTask

    resp = _call(tmp_path, "/synthesize", engine=_Engine(_missing_sample_check), extra={"voice_ref": path})
    cid = resp.json()["detail"]["correlation_id"]
    handler = RemoteBridgeHandler(tts_client_factory=lambda: TtsClient("http://127.0.0.1:7862"))
    bridge = type("B", (), {"synthesize": staticmethod(handler.synthesize)})()
    task = ApiSynthesisTask(task_id="t-job", engine_id="mock_val", text="x", output_path=str(tmp_path / "o.wav"))
    # Only the HTTP boundary is replaced: the real client, bridge handler and task run.
    with patch("httpx.post", return_value=httpx.Response(422, json=resp.json())), \
         patch("app.engines.bridge.create_voice_bridge", return_value=bridge):
        result = task.run()
    assert result.status == "failed"
    assert result.message == f"The synthesis request could not be completed: the voice sample for this request could not be found. (voice_sample_missing, ref {cid})".replace(
        "The synthesis request could not be completed: the voice sample", "The voice sample"
    )
    for marker in LEAK_MARKERS + ["127.0.0.1", "EngineUnavailableError", "TtsServer", "http"]:
        assert marker not in result.message


@pytest.mark.parametrize("path", LEAKY_PATHS)
def test_api_task_containment_failure_message_has_no_path(path, caplog):
    from app.orchestration.tasks.api_synthesis import ApiSynthesisTask

    task = ApiSynthesisTask(
        task_id="t-leak", engine_id="xtts", text="x", output_path="/tmp/o.wav", voice_ref=path.replace("./", "/outside/")
    )
    with caplog.at_level(logging.ERROR, logger="app.orchestration.failure_message"):
        result = task.run()
    assert result.status == "failed" and result.retriable is False
    for marker in LEAK_MARKERS:
        assert marker not in (result.message or "")
    ref = result.message.rsplit("ref ", 1)[-1].rstrip(").")
    assert ref and result.message.startswith("The task failed unexpectedly.")
    record = _one_record_with(caplog, ref)
    assert task.voice_ref in record.getMessage()


def test_not_ready_503_is_fixed_text_only(tmp_path):
    resp = _call(tmp_path, "/synthesize", engine=_Engine(), status="needs_setup")
    assert resp.status_code == 503
    assert resp.json()["detail"] == "Engine mock_val is not ready (status: needs_setup)"


def test_failed_verification_503_does_not_echo_the_verification_error(tmp_path, caplog):
    leak = r"import failed C:\Users\Jane Doe\engine\secret.py"
    with caplog.at_level(logging.ERROR, logger="app.tts_server.server"):
        resp = _call(
            tmp_path, "/synthesize", engine=_Engine(),
            plugin_overrides={"verification_error": leak, "verified": False},
        )
    assert resp.status_code == 503
    assert resp.json()["detail"] == "Engine mock_val failed verification."
    for marker in ["Jane", "secret", "import failed"]:
        assert marker not in resp.text
    assert any(leak in r.getMessage() for r in caplog.records)


def test_unverified_503_is_fixed_text_only(tmp_path):
    resp = _call(tmp_path, "/synthesize", engine=_Engine(), plugin_overrides={"verified": False})
    assert resp.status_code == 503
    assert resp.json()["detail"] == "Engine mock_val has not passed verification."
