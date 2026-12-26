"""TTS Server lines reach the app log at the level the server wrote them."""
from __future__ import annotations

import io
import logging

from app.engines.watchdog import TtsServerWatchdog

LINES = [
    "[INFO] Server listening on 7862",
    "[WARNING] Voice sample is short",
    "[ERROR] Synthesis failed for engine xtts [correlation_id=083129cf8d6e]: XTTS synthesis did not produce an audio file.",
    "Traceback (most recent call last):",
    '  File "server.py", line 815, in synth',
    "RuntimeError: XTTS synthesis did not produce an audio file.",
    "[CRITICAL] Out of memory",
    "[PROGRESS] 50% task-1",
    "Plain chatter after the progress line",
    "ERROR:app.tts_server.server:Synthesis failed for engine xtts [correlation_id=083129cf8d6e]: boom",
    "  continuation of that one",
    "INFO:app.tts_server.server:recovered",
    "after recovered",
]


def _levels(caplog):
    caplog.set_level(logging.DEBUG, logger="app.engines.watchdog")
    wd = TtsServerWatchdog()
    wd._drain_stream(None, "stderr", io.StringIO("\n".join(LINES) + "\n"))
    return [(r.levelno, r.getMessage().split("] ", 1)[1]) for r in caplog.records if "[tts-server-stderr]" in r.getMessage()]


def test_server_levels_and_traceback_lines_are_kept(caplog):
    got = _levels(caplog)
    assert [lvl for lvl, _ in got] == [
        logging.DEBUG,
        logging.WARNING,
        logging.ERROR,
        logging.ERROR,
        logging.ERROR,
        logging.ERROR,
        logging.ERROR,
        logging.DEBUG,
        logging.DEBUG,
        logging.ERROR,
        logging.ERROR,
        logging.DEBUG,
        logging.DEBUG,
    ]
    assert "083129cf8d6e" in got[2][1]


def test_one_error_does_not_promote_the_chatter_that_follows(caplog):
    caplog.set_level(logging.DEBUG, logger="app.engines.watchdog")
    wd = TtsServerWatchdog()
    lines = [
        "[ERROR] Synthesis failed",
        "Synthesizing:  50%|#####     | 1/2 [00:01<00:01]",
        "model warm, waiting for jobs",
    ]
    wd._drain_stream(None, "stderr", io.StringIO("\n".join(lines) + "\n"))
    levels = [r.levelno for r in caplog.records if "[tts-server-stderr]" in r.getMessage()]
    assert levels == [logging.ERROR, logging.DEBUG, logging.DEBUG]


def test_promoted_server_lines_are_redacted(caplog):
    caplog.set_level(logging.DEBUG, logger="app.engines.watchdog")
    wd = TtsServerWatchdog()
    wd._drain_stream(None, "stderr", io.StringIO("[ERROR] request failed api_key=sk-live-123456\n"))
    messages = [r.getMessage() for r in caplog.records if "[tts-server-stderr]" in r.getMessage()]
    assert messages and "sk-live-123456" not in messages[0]
