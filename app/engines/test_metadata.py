"""Where Studio keeps an engine's latest self-test result.

The result is Studio's own record, so it lives in the engine's plugin data
directory (``PLUGIN_DATA_DIR/<engine_id>/last_test.json``), never inside the
installed plugin folder, which may be a pinned checkout.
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
