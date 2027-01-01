"""Where an engine's latest self-test result and audio live.

Both sit in the engine's plugin data directory
(``PLUGIN_DATA_DIR/<engine_id>/last_test.json`` and ``test_output.wav``), never
inside the installed plugin folder, which may be a pinned checkout.
"""

from __future__ import annotations

from pathlib import Path

from app.engines.engine_ids import is_valid_engine_id
from app.utils.pathing import contained_path


def last_test_path(engine_id: str) -> Path:
    """Return the ``last_test.json`` path for *engine_id*.

    Raises ValueError for an id that is not a valid engine id.
    """
    if not is_valid_engine_id(engine_id):
        raise ValueError(f"Invalid engine_id {engine_id!r}")
    from app.core.config import PLUGIN_DATA_DIR  # noqa: PLC0415

    return contained_path(PLUGIN_DATA_DIR, engine_id, "last_test.json")


TEST_AUDIO_FILENAME = "test_output.wav"


def engine_test_audio_path(engine_id: str, legacy_plugin_dir: Path | None = None) -> Path:
    """Return the self-test audio path for *engine_id*.

    An engine built on SDK 1.6 or older still writes ``assets/test_output.wav``
    in its own folder; that file is used only when plugin data has none.

    Raises ValueError for an id that is not a valid engine id.
    """
    if not is_valid_engine_id(engine_id):
        raise ValueError(f"Invalid engine_id {engine_id!r}")
    from app.core.config import PLUGIN_DATA_DIR  # noqa: PLC0415

    path = contained_path(PLUGIN_DATA_DIR, engine_id, TEST_AUDIO_FILENAME)
    if not path.exists() and legacy_plugin_dir is not None:
        legacy = contained_path(legacy_plugin_dir, "assets", TEST_AUDIO_FILENAME)
        if legacy.exists():
            return legacy
    return path
