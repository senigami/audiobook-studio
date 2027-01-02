"""#393: a timed-out attempt is cancelled on the server; a retry of the same
task id is not cancelled by the stale marker (cancel is keyed by task id plus
attempt id)."""

from __future__ import annotations

import asyncio

from pathlib import Path
from unittest.mock import patch

import httpx

import app.tts_server.server as server
from app.engines.tts_client import TtsClient, TtsServerConnectionError
from app.engines.voice.sdk import TTSResult
from tests.tts_server.test_server_concurrency import _make_verified_plugin, _NoopHooks


def _synthesize(tmp_path: Path, *, attempt_id, pre_cancel=None):
    """POST /synthesize; the engine reports its cancel_check as the outcome."""

    class _Engine:
        def check_env(self): return True, "OK"
        def hooks(self): return _NoopHooks()
        def check_request(self, req): return True, "OK"
        def synthesize(self, req):
            if req.cancel_check():
                return TTSResult(ok=False, error="cancelled")
            return TTSResult(ok=True, output_path=req.output_path, duration_sec=1.0)
        def check_output(self, req, res): return True, "OK"

    plugin = _make_verified_plugin("mock_cancel", _Engine(), tmp_path / "tts_mock_cancel")

    async def _run():
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.server.load_settings", return_value={}), \
             patch("app.tts_server.server._engine_readiness_status", return_value="ready"):
            from httpx import ASGITransport, AsyncClient
            async with AsyncClient(transport=ASGITransport(app=server.app), base_url="http://127.0.0.1") as c:
                if pre_cancel is not None:
                    r = await c.post("/tasks/seg-1/cancel", json=pre_cancel)
                    assert r.status_code == 200
                return await c.post("/synthesize", json={
                    "engine_id": "mock_cancel", "text": "Hi", "task_id": "seg-1",
                    "attempt_id": attempt_id, "output_path": str(tmp_path / "o.wav"),
                })

    return asyncio.run(_run())


def test_stale_attempt_marker_does_not_cancel_retry(tmp_path):
    """R1 revert-check: with markers keyed by task id alone, the retry (same
    task id, new attempt id) sees the stale marker and is cancelled."""
    server._cancelled_tasks.clear()
    resp = _synthesize(tmp_path, attempt_id="attempt-2", pre_cancel={"attempt_id": "attempt-1"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["ok"] is True


def test_marker_for_same_attempt_cancels(tmp_path):
    server._cancelled_tasks.clear()
    assert server._is_task_cancelled("seg-1", "a1") is False
    server.cancel_task("seg-1", server.CancelRequest(attempt_id="a1"))
    assert server._is_task_cancelled("seg-1", "a1") is True
    assert server._is_task_cancelled("seg-1", "a2") is False
    server._cancelled_tasks.clear()


def test_whole_task_cancel_still_cancels_every_attempt():
    server._cancelled_tasks.clear()
    server.cancel_task("seg-9")
    assert server._is_task_cancelled("seg-9", "any-attempt") is True
    server._cancelled_tasks.clear()


def test_client_timeout_cancels_that_attempt_and_retry_uses_new_attempt_id():
    client = TtsClient("http://127.0.0.1:7862")
    seen: list[tuple[str, dict]] = []
    cancel_timeouts: list[float] = []

    def fake_post(url, json=None, timeout=None, headers=None, trust_env=None):
        seen.append((url, json))
        if url.endswith("/cancel"):
            cancel_timeouts.append(timeout)
        if url.endswith("/synthesize") and len([u for u, _ in seen if u.endswith("/synthesize")]) == 1:
            raise httpx.ReadTimeout("slow")
        resp = httpx.Response(200, json={"ok": True, "output_path": "o.wav"}, request=httpx.Request("POST", url))
        return resp

    with patch("httpx.post", side_effect=fake_post):
        try:
            client.synthesize(engine_id="e", text="t", output_path="o.wav", task_id="seg-1")
            raised = False
        except TtsServerConnectionError:
            raised = True
        client.synthesize(engine_id="e", text="t", output_path="o.wav", task_id="seg-1")

    assert raised
    synth = [p for u, p in seen if u.endswith("/synthesize")]
    cancels = [p for u, p in seen if u.endswith("/cancel")]
    assert len(cancels) == 1
    assert cancels[0]["attempt_id"] == synth[0]["attempt_id"]
    assert synth[1]["attempt_id"] != synth[0]["attempt_id"]
    assert synth[0]["task_id"] == synth[1]["task_id"] == "seg-1"
    # The cancel after a timeout is bounded: it must not add a second full
    # read timeout on a server that just failed to answer.
    assert cancel_timeouts and cancel_timeouts[0] <= 10.0


def test_user_cancel_survives_a_late_finishing_attempt(tmp_path):
    """#462: a user cancel stops the retry even when the timed-out attempt finishes later.

    Before the fix any finishing attempt cleared the whole-task marker, so a
    late attempt-1 finishing after the user cancel let attempt-2 keep rendering.
    """
    import threading

    started = {"a1": threading.Event(), "a2": threading.Event()}
    release = {"a1": threading.Event(), "a2": threading.Event()}
    saw_cancel: dict[str, bool] = {}

    class _Engine:
        def check_env(self): return True, "OK"
        def hooks(self): return _NoopHooks()
        def check_request(self, req): return True, "OK"
        def synthesize(self, req):
            started[req.text].set()
            assert release[req.text].wait(5)
            saw_cancel[req.text] = req.cancel_check()
            return TTSResult(ok=True, output_path=req.output_path, duration_sec=1.0)
        def check_output(self, req, res): return True, "OK"

    plugin = _make_verified_plugin("mock_cancel", _Engine(), tmp_path / "tts_mock_cancel")
    server._cancelled_tasks.clear()
    server._live_task_attempts.clear()

    async def _run():
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.server.load_settings", return_value={}), \
             patch("app.tts_server.server._engine_readiness_status", return_value="ready"):
            from httpx import ASGITransport, AsyncClient
            async with AsyncClient(transport=ASGITransport(app=server.app), base_url="http://127.0.0.1") as c:
                def synth(attempt):
                    return asyncio.create_task(c.post("/synthesize", json={
                        "engine_id": "mock_cancel", "text": attempt, "task_id": "seg-1",
                        "attempt_id": attempt, "output_path": str(tmp_path / f"{attempt}.wav"),
                    }))

                first = synth("a1")
                assert await asyncio.to_thread(started["a1"].wait, 5)
                retry = synth("a2")
                assert await asyncio.to_thread(started["a2"].wait, 5)
                # The user cancels the whole task while both attempts are live.
                assert (await c.post("/tasks/seg-1/cancel", json={})).status_code == 200
                release["a1"].set()
                await first
                release["a2"].set()
                await retry

    try:
        asyncio.run(_run())
        assert saw_cancel == {"a1": True, "a2": True}
        # Once no attempt is live the whole-task marker is cleared as before.
        assert ("seg-1", "") not in server._cancelled_tasks
        assert "seg-1" not in server._live_task_attempts
    finally:
        for ev in release.values():
            ev.set()
        server._cancelled_tasks.clear()
        server._live_task_attempts.clear()
