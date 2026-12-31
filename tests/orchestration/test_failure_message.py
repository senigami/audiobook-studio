"""Job failure messages are fixed text plus a ref id; the real error is logged once."""

from __future__ import annotations

import logging
from unittest.mock import MagicMock, patch

import httpx
import pytest

from app.engines.bridge_remote import RemoteBridgeHandler
from app.engines.tts_client import TtsClient
from app.orchestration.failure_message import failure_message

CODED_422 = {
    "detail": {
        "code": "voice_sample_missing",
        "message": "The voice sample for this request could not be found.",
        "correlation_id": "abc123def456",
    }
}
LEAKS = ["127.0.0.1", "EngineUnavailableError", "TtsServer", "Jane", "secret", "http", "ValueError", "boom"]


def _remote_bridge():
    handler = RemoteBridgeHandler(tts_client_factory=lambda: TtsClient("http://127.0.0.1:7862"))
    return type("B", (), {"synthesize": staticmethod(handler.synthesize)})()


def _dispatch(orchestrator, make_task, bridge):
    task = make_task(task_type="synthesis")
    task.prefers_local_execution = False
    task.to_bridge_request = lambda: {"engine_id": "xtts", "script_text": "hi", "output_path": "o.wav"}
    orchestrator.voice_bridge = bridge
    context = task.describe()
    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry") as reg:
        reg.return_value = MagicMock(get_handler=MagicMock(return_value=None))
        return orchestrator._dispatch(task=task, context=context)


def test_coded_failure_through_real_bridge_and_orchestrator(orchestrator, make_task, caplog):
    with patch("httpx.post", return_value=httpx.Response(422, json=CODED_422)), \
         caplog.at_level(logging.ERROR):
        result = _dispatch(orchestrator, make_task, _remote_bridge())
    assert result.status == "failed"
    assert result.retriable is True
    assert result.message.startswith(
        "The voice sample for this request could not be found. (voice_sample_missing, ref abc123def456)"
    )
    for marker in LEAKS:
        assert marker not in result.message
    carrying = [r for r in caplog.records if "abc123def456" in r.getMessage()]
    assert len(carrying) == 1
    assert "EngineUnavailableError" in carrying[0].getMessage()
    assert carrying[0].exc_info is not None


def test_uncoded_exception_gets_generic_sentence_and_fresh_ref(orchestrator, make_task, caplog):
    bridge = MagicMock()
    bridge.synthesize.side_effect = RuntimeError(r"boom C:\Users\Jane Doe\secret.wav http://127.0.0.1:1/x")
    with caplog.at_level(logging.ERROR):
        result = _dispatch(orchestrator, make_task, bridge)
    assert result.status == "failed" and result.retriable is False
    assert result.message.startswith("The task failed unexpectedly. (ref ")
    ref = result.message.split("(ref ", 1)[1].split(")", 1)[0]
    assert len(ref) == 12
    for marker in LEAKS:
        assert marker not in result.message
    carrying = [r for r in caplog.records if ref in r.getMessage()]
    assert len(carrying) == 1
    assert "RuntimeError" in carrying[0].getMessage() and "Jane Doe" in carrying[0].getMessage()


def test_code_is_found_anywhere_in_the_cause_chain():
    inner = RuntimeError("inner")
    inner.error_code = "timeout"
    inner.correlation_id = "0123456789ab"
    inner.server_message = "Synthesis timed out."
    try:
        try:
            raise inner
        except RuntimeError as caught:
            raise ValueError("wrapped C:\\secret") from caught
    except ValueError as outer:
        assert failure_message(outer, where="t") == "Synthesis timed out. (timeout, ref 0123456789ab)"


@pytest.mark.parametrize("generic", ["Stitching failed.", "The task failed unexpectedly."])
def test_generic_sentence_is_caller_chosen_and_never_includes_text(generic):
    message = failure_message(ValueError("secret"), where="t", generic=generic)
    assert message.startswith(generic + " (ref ") and "secret" not in message
