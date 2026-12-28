"""Point every data path of the real backend at one throwaway folder.

Call before the first ``app`` import: the paths are read at import time.
"""
import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]


def use_throwaway_data() -> Path:
    data = Path(tempfile.mkdtemp(prefix="abf-e2e-"))
    atexit.register(shutil.rmtree, data, ignore_errors=True)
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
    return data
