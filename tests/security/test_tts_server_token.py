"""The TTS Server answers only a caller holding Studio's start-up token (#808)."""
import io
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest
from starlette.testclient import TestClient

import app.tts_server.server as server_mod
from app.engines import tts_auth
from app.engines.tts_client import TtsClient
from app.engines.watchdog import TtsServerWatchdog

ROOT = Path(__file__).resolve().parents[2]
REFUSAL = {"detail": "This voice server only answers Audiobook Studio."}


@pytest.fixture()
def bare_client(monkeypatch):
    client = TestClient(server_mod.app)
    del client.headers[tts_auth.TOKEN_HEADER]
    return client


@pytest.mark.parametrize("method, path", [
    ("GET", "/health"), ("GET", "/ready"), ("GET", "/engines"), ("GET", "/openapi.json"),
    ("POST", "/synthesize"), ("POST", "/plugins/refresh"), ("DELETE", "/engines/xtts"),
])
@pytest.mark.parametrize("sent", [None, "", "wrong-token"])
def test_request_without_the_token_is_refused(bare_client, method, path, sent):
    headers = {} if sent is None else {tts_auth.TOKEN_HEADER: sent}

    response = bare_client.request(method, path, headers=headers)

    assert response.status_code == 401
    assert response.json() == REFUSAL


def test_request_with_the_token_is_answered(bare_client, monkeypatch):
    monkeypatch.setattr(server_mod, "_auth_token", "right-token")

    assert bare_client.get("/ready", headers={tts_auth.TOKEN_HEADER: "right-token"}).status_code == 200


def test_server_with_no_token_configured_refuses_everything(bare_client, monkeypatch):
    monkeypatch.setattr(server_mod, "_auth_token", "")

    assert bare_client.get("/ready").status_code == 401
    assert bare_client.get("/ready", headers={tts_auth.TOKEN_HEADER: ""}).status_code == 401


def test_client_sends_the_issued_token_on_every_verb():
    token = tts_auth.issue_token()
    tts_auth.use_token(token)
    sent = []
    ok = httpx.Response(200, json={})

    def record(url, **kwargs):
        sent.append(kwargs.get("headers"))
        return ok

    client = TtsClient("http://127.0.0.1:7862")
    with patch("httpx.get", record), patch("httpx.post", record), \
         patch("httpx.put", record), patch("httpx.delete", record):
        client.ping()
        client.health()
        client.synthesize(engine_id="xtts", text="hi", output_path="/x.wav")
        client.update_settings("xtts", {})
        client.clear_setting("xtts", "api_key")
        client.import_plugin(b"zip", "p.zip")

    assert sent == [{tts_auth.TOKEN_HEADER: token}] * 6


def test_every_start_passes_a_new_token_on_stdin_only(tmp_path, caplog):
    watchdog = TtsServerWatchdog(server_script=tmp_path / "tts_server.py", plugins_dir=tmp_path)
    procs = []

    def fake_popen(cmd, **kwargs):
        proc = MagicMock(pid=4242)
        proc.cmd, proc.kwargs = cmd, kwargs
        procs.append(proc)
        return proc

    caplog.set_level("DEBUG")
    with patch("app.engines.watchdog.subprocess.Popen", fake_popen), \
         patch.object(watchdog, "_wait_for_ready", return_value=7999), \
         patch("app.engines.watchdog.write_tts_server_runtime_marker"):
        watchdog._spawn()
        watchdog._spawn()  # a respawn

    tokens = [proc.stdin.write.call_args.args[0].strip() for proc in procs]
    assert len(set(tokens)) == 2 and all(len(t) >= 32 for t in tokens)
    assert tts_auth.auth_headers() == {tts_auth.TOKEN_HEADER: tokens[1]}
    for proc, token in zip(procs, tokens):
        assert "--token-stdin" in proc.cmd
        assert proc.kwargs["stdin"] == subprocess.PIPE
        assert token not in " ".join(proc.cmd)
        assert token not in str(proc.kwargs.get("env"))
        assert token not in caplog.text
        proc.stdin.close.assert_called_once()


def test_startup_token_comes_from_stdin_or_the_developer_variable():
    environ = {tts_auth.TOKEN_ENV: "by-hand"}
    assert tts_auth.read_startup_token(True, io.StringIO("piped\n"), environ) == "piped"
    assert environ == {}

    environ = {tts_auth.TOKEN_ENV: "by-hand"}
    assert tts_auth.read_startup_token(False, io.StringIO(""), environ) == "by-hand"
    assert environ == {}


def test_entry_point_will_not_start_without_a_token():
    env = {"PATH": "/usr/bin:/bin", "APP_TEST_MODE": "1"}
    result = subprocess.run(
        [sys.executable, str(ROOT / "tts_server.py"), "--no-verify"],
        capture_output=True, text=True, env=env, timeout=12,
    )

    assert result.returncode == 1
    assert tts_auth.TOKEN_ENV in result.stderr
    assert "READY:" not in result.stdout


def test_the_new_token_is_not_sent_before_its_server_has_named_its_port(tmp_path):
    """Until READY the address may belong to another program, e.g. one holding 7862 at boot."""
    watchdog = TtsServerWatchdog(server_script=tmp_path / "tts_server.py", plugins_dir=tmp_path)
    proc = MagicMock(pid=4242)
    sent_while_starting = []

    def wait_for_ready(_proc):
        with patch("httpx.get", lambda url, **kw: sent_while_starting.append(kw["headers"]) or httpx.Response(200, json={})):
            watchdog.get_client().health()
        return 7999

    with patch("app.engines.watchdog.subprocess.Popen", return_value=proc), \
         patch.object(watchdog, "_wait_for_ready", side_effect=wait_for_ready), \
         patch("app.engines.watchdog.write_tts_server_runtime_marker"):
        watchdog._spawn()

    token = proc.stdin.write.call_args.args[0].strip()
    assert sent_while_starting and token not in str(sent_while_starting)
    assert tts_auth.auth_headers() == {tts_auth.TOKEN_HEADER: token}
