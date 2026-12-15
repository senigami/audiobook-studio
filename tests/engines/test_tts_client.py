"""Tests for the TTS Server HTTP client."""

from __future__ import annotations

import pytest

from unittest.mock import MagicMock, patch

from app.engines.tts_client import (
    TtsClient,
    TtsServerConnectionError,
    TtsServerResponseError,
    _safe_id,
)


class TestSafeId:
    def test_valid_id_passthrough(self):
        assert _safe_id("xtts") == "xtts"

    def test_strips_dangerous_characters(self):
        assert _safe_id("xtts/../secret") == "xttssecret"

    def test_empty_id_raises(self):
        with pytest.raises(ValueError):
            _safe_id("")

    def test_only_special_chars_raises(self):
        with pytest.raises(ValueError):
            _safe_id("../../")


class TestTtsClientHealth:
    def test_ping_returns_true_on_200(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 200

        captured = {}

        def fake_get(url, timeout=None):
            captured["url"] = url
            return mock_resp

        with patch("httpx.get", side_effect=fake_get):
            assert client.ping() is True
        assert captured["url"].endswith("/ready")

    def test_ping_returns_false_on_207(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 207

        with patch("httpx.get", return_value=mock_resp):
            assert client.ping() is False

    def test_ping_returns_false_on_connection_error(self):
        import httpx
        client = TtsClient("http://127.0.0.1:7862")

        with patch("httpx.get", side_effect=httpx.ConnectError("refused")):
            assert client.ping() is False

    def test_ping_returns_false_on_non_200(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 500

        with patch("httpx.get", return_value=mock_resp):
            assert client.ping() is False


class TestTtsClientGet:

    def test_get_raises_on_500(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 500
        mock_resp.text = "Internal Server Error"

        with patch("httpx.get", return_value=mock_resp):
            with pytest.raises(TtsServerResponseError):
                client.health()

    def test_response_error_preserves_status_code_and_detail(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 400
        mock_resp.json.return_value = {"detail": "Plugin manifest failed validation."}
        mock_resp.text = "Bad Request"

        with patch("httpx.post", return_value=mock_resp):
            with pytest.raises(TtsServerResponseError) as exc_info:
                client.preview_github_plugin("https://github.com/audiobook-studio/bad.git")

        assert exc_info.value.status_code == 400
        assert exc_info.value.detail == "Plugin manifest failed validation."

    def test_structured_error_detail_exposes_code_and_correlation_id(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 500
        mock_resp.json.return_value = {
            "detail": {"code": "timeout", "message": "Synthesis timed out.", "correlation_id": "abc123def456"}
        }
        mock_resp.text = "ignored"

        with patch("httpx.post", return_value=mock_resp):
            with pytest.raises(TtsServerResponseError) as exc_info:
                client.preview_github_plugin("https://github.com/audiobook-studio/bad.git")

        err = exc_info.value
        assert err.error_code == "timeout"
        assert err.correlation_id == "abc123def456"
        assert err.detail == "Synthesis timed out. (timeout, ref abc123def456)"


class TestTtsClientSynthesize:
    def test_synthesize_sends_correct_payload(self):
        client = TtsClient("http://127.0.0.1:7862")

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "ok": True,
            "engine_id": "xtts",
            "output_path": "/tmp/out.wav",
        }

        captured = {}

        def fake_post(url, json=None, timeout=None):
            captured["url"] = url
            captured["json"] = json
            return mock_resp

        with patch("httpx.post", fake_post):
            result = client.synthesize(
                engine_id="xtts",
                text="Hello world",
                output_path="/tmp/out.wav",
                language="en",
            )

        assert captured["json"]["engine_id"] == "xtts"
        assert captured["json"]["text"] == "Hello world"
        assert result["ok"] is True

    def test_synthesize_raises_on_connection_error(self):
        import httpx as _httpx
        client = TtsClient("http://127.0.0.1:7862")

        with patch("httpx.post", side_effect=_httpx.ConnectError("refused")):
            with pytest.raises(TtsServerConnectionError):
                client.synthesize(
                    engine_id="xtts",
                    text="Test",
                    output_path="/tmp/out.wav",
                )


class TestSynthesizeTimeoutCancel:
    """A read timeout must stop the server-side render so a retry does not duplicate it."""

    def _client_with_timeout(self):
        import httpx as _httpx

        calls = []

        def fake_post(url, json=None, timeout=None):
            calls.append((url, json))
            if url.endswith("/synthesize"):
                raise _httpx.ReadTimeout("slow")
            resp = MagicMock()
            resp.status_code = 200
            resp.json.return_value = {"ok": True}
            return resp

        return TtsClient("http://127.0.0.1:7862"), calls, fake_post

    def test_timeout_sends_one_cancel_naming_the_payload_request_id(self):
        client, calls, fake_post = self._client_with_timeout()

        with patch("httpx.post", fake_post):
            with pytest.raises(TtsServerConnectionError):
                client.synthesize(
                    engine_id="xtts", text="Hi", output_path="/tmp/o.wav", task_id="job-1"
                )

        cancels = [u for u, _ in calls if u.endswith("/cancel")]
        assert cancels == ["http://127.0.0.1:7862/tasks/job-1/cancel"]
        assert calls[0][1]["task_id"] == "job-1"

    def test_a_request_id_is_generated_when_the_caller_gives_none(self):
        client, calls, fake_post = self._client_with_timeout()

        with patch("httpx.post", fake_post):
            with pytest.raises(TtsServerConnectionError):
                client.synthesize(engine_id="xtts", text="Hi", output_path="/tmp/o.wav")

        request_id = calls[0][1]["task_id"]
        assert request_id
        assert [u for u, _ in calls if u.endswith("/cancel")] == [
            f"http://127.0.0.1:7862/tasks/{request_id}/cancel"
        ]

    def test_each_call_without_a_task_id_gets_its_own_request_id(self):
        client, calls, fake_post = self._client_with_timeout()

        with patch("httpx.post", fake_post):
            for _ in range(2):
                with pytest.raises(TtsServerConnectionError):
                    client.synthesize(engine_id="xtts", text="Hi", output_path="/tmp/o.wav")

        synth_ids = [j["task_id"] for u, j in calls if u.endswith("/synthesize")]
        assert len(set(synth_ids)) == 2

    def test_connect_error_sends_no_cancel(self):
        import httpx as _httpx

        client = TtsClient("http://127.0.0.1:7862")
        with patch("httpx.post", side_effect=_httpx.ConnectError("refused")) as post:
            with pytest.raises(TtsServerConnectionError):
                client.synthesize(engine_id="xtts", text="Hi", output_path="/tmp/o.wav")

        assert post.call_count == 1

    def test_a_failing_cancel_still_raises_the_original_timeout(self):
        import httpx as _httpx

        client = TtsClient("http://127.0.0.1:7862")
        with patch("httpx.post", side_effect=_httpx.ReadTimeout("slow")):
            with pytest.raises(TtsServerConnectionError, match="timed out"):
                client.synthesize(engine_id="xtts", text="Hi", output_path="/tmp/o.wav")
