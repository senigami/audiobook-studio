"""Boot the real backend against a throwaway data dir with a known seed.

Used by Playwright's webServer (frontend/playwright.seeded.config.ts). Never points at
the owner's data: every path lives under a fresh temp directory, wiped on exit.

Seed: voices "E2E Aria", "E2E Bram" (no engine) and "E2E Cora" (Mixed engine), v2
layout, Default variant, plus the project "E2E Voice Book" with two chapters. The
project starts with no voice set.
"""
import atexit
import json
import os
import shutil
import signal
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
PORT = int(os.environ.get("E2E_BACKEND_PORT", "8124"))
if PORT == 8123:
    sys.exit("seeded_backend: port 8123 is the real Studio server; pick another port")

data = Path(tempfile.mkdtemp(prefix="abf-e2e-"))
atexit.register(shutil.rmtree, data, ignore_errors=True)


def _exit_on_signal(signum, _frame):
    # Playwright stops this process with SIGTERM (gracefulShutdown in the config).
    # uvicorn shuts down, then re-raises the signal; turning it into SystemExit
    # here lets atexit remove the temp dir instead of the default handler
    # killing the process with the dir still on disk.
    raise SystemExit(128 + signum)


signal.signal(signal.SIGTERM, _exit_on_signal)
signal.signal(signal.SIGINT, _exit_on_signal)

# BASE_DIR stays the repo (the TTS Server script and plugins live there); every
# path that holds data is redirected into the temp dir.
os.environ.update(
    AUDIOBOOK_BASE_DIR=str(REPO),
    PLUGINS_DIR=str(REPO / "tts_engines"),
    VOICES_DIR=str(data / "voices"),
    PROJECTS_DIR=str(data / "projects"),
    REPORT_DIR=str(data / "reports"),
    LEGACY_COVER_DIR=str(data / "uploads" / "covers"),
    TRANSIENT_DIR=str(data / "transient"),
    TRASH_DIR=str(data / "trash"),
    LOG_DIR=str(data / "logs"),
    PLUGIN_DATA_DIR=str(data / "plugin_data"),
    STATE_FILE=str(data / "state.json"),
    DB_PATH=str(data / "audiobook_studio_test.db"),
    STUDIO_DB_PATH=str(data / "studio_test.db"),
    STUDIO_RECOVER_ON_STARTUP="0",
    APP_TEST_MODE="1",
)
sys.path.insert(0, str(REPO))

# Aria and Bram name no engine, so the app treats them as unavailable to render.
# Cora is pinned to the bundled Mixed engine, which needs no model, so a chapter
# voiced by her passes the enqueue checks. Specs pause the orchestrator first, so
# nothing is ever synthesized.
for name, engine in (("E2E Aria", None), ("E2E Bram", None), ("E2E Cora", "mixed")):
    root = data / "voices" / name
    (root / "Default").mkdir(parents=True)
    profile = {"version": 2, "name": name}
    if engine:
        profile["engine"] = engine
    (root / "voice.json").write_text(json.dumps({"version": 2, "name": name}))
    (root / "Default" / "profile.json").write_text(json.dumps(profile))
    (root / "Default" / "sample.wav").write_bytes(b"RIFF")

from app.db import init_db  # noqa: E402
from app.db.projects import create_project  # noqa: E402
from app.db.chapters import create_chapter  # noqa: E402

init_db()
pid = create_project("E2E Voice Book")
create_chapter(pid, "Chapter One", "Hello there.", sort_order=0)
create_chapter(pid, "Chapter Two", "General Kenobi.", sort_order=1)

import uvicorn  # noqa: E402

uvicorn.run("run:app", host="127.0.0.1", port=PORT, log_level="warning")
