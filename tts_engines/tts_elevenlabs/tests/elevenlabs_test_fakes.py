"""Plain helpers for the ElevenLabs plugin tests (a uniquely named module: several plugin
test folders each have a conftest.py, so tests never import from conftest)."""

from __future__ import annotations

from pathlib import Path
from typing import Callable

import httpx

SECRET_KEY = "sk_test_SECRET_do_not_leak_123"


class FakeElevenLabs:
    """Routes requests to a handler and records them."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.handler: Callable[[httpx.Request], httpx.Response] = lambda r: httpx.Response(404, json={})

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self.handler(request)

    def to(self, method: str, path: str) -> list[httpx.Request]:
        return [r for r in self.requests if r.method == method and r.url.path == path]


def audio_response(mp3: bytes) -> httpx.Response:
    return httpx.Response(200, content=mp3, headers={"content-type": "audio/mpeg"})


def plugin_dir() -> Path:
    return Path(__file__).resolve().parents[1]
