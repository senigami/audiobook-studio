"""Calls to the local voice server carry a private token, so no environment proxy may see them (#808)."""

from __future__ import annotations

import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.engines import tts_auth
from app.engines.tts_client import TtsClient


def _serve(seen: list):
    class Handler(BaseHTTPRequestHandler):
        def _answer(self):
            self.rfile.read(int(self.headers.get("Content-Length") or 0))
            seen.append((self.command, self.path, self.headers.get(tts_auth.TOKEN_HEADER)))
            body = b"{}"
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        do_GET = do_POST = do_PUT = do_DELETE = _answer

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture
def servers(monkeypatch):
    """A voice server, and a proxy that every other request in this process would use."""
    voice_seen: list = []
    proxy_seen: list = []
    voice, proxy = _serve(voice_seen), _serve(proxy_seen)
    proxy_url = f"http://127.0.0.1:{proxy.server_port}"
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        monkeypatch.setenv(name, proxy_url)
    for name in ("NO_PROXY", "no_proxy"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(tts_auth, "_client_token", "secret-token")
    yield f"http://127.0.0.1:{voice.server_port}", voice_seen, proxy_seen
    for server in (voice, proxy):
        server.shutdown()
        server.server_close()


def test_no_call_to_the_voice_server_goes_through_a_proxy(servers):
    url, voice_seen, proxy_seen = servers
    client = TtsClient(url)

    assert client.ping() is True  # the watchdog's heartbeat
    client.health()  # the watchdog's and the registry's health check
    client.get_settings("xtts")
    client.refresh_plugins()
    client.import_plugin(b"zip", "plugin.zip")
    client.update_settings("xtts", {})
    client.clear_setting("xtts", "speed")

    assert proxy_seen == []
    assert [method for method, _, _ in voice_seen] == ["GET", "GET", "GET", "POST", "POST", "PUT", "DELETE"]
    assert {token for _, _, token in voice_seen} == {"secret-token"}
