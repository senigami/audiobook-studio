"""The shared secret between Studio and its TTS Server (#808).

Studio makes a new token each time it starts the server and hands it over on the
server's stdin, so it never appears in a command line, a process environment
listing or a log. Every request to the server must carry it.
"""

from __future__ import annotations

import secrets
from typing import MutableMapping, TextIO

TOKEN_HEADER = "X-Studio-TTS-Token"
# Only for starting tts_server.py by hand during development.
TOKEN_ENV = "STUDIO_TTS_SERVER_TOKEN"

_client_token = ""


def issue_token() -> str:
    """Make the token for the server about to start. Nothing sends it until ``use_token``."""
    return secrets.token_urlsafe(32)


def use_token(token: str) -> None:
    """Send this token from now on: its server is up and has named its port.

    Any sooner, and a call could hand the token to whatever other program
    holds the old or default port while the server is still starting.
    """
    global _client_token
    _client_token = token


def auth_headers() -> dict[str, str]:
    return {TOKEN_HEADER: _client_token} if _client_token else {}


def read_startup_token(from_stdin: bool, stream: TextIO, environ: MutableMapping[str, str]) -> str:
    """The token the server was started with, or "" when none was given.

    The environment value is removed either way so engine subprocesses never
    inherit it.
    """
    from_env = environ.pop(TOKEN_ENV, "")
    return (stream.readline() if from_stdin else from_env).strip()
