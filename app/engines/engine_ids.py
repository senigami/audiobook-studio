"""The one engine-id rule for Studio and the TTS Server.

Stdlib only and free of import-time side effects so every layer (API routers,
the TTS Server, the engine registry) can share it.
"""

from __future__ import annotations

import re

# Spec plugin-contract.md: engine ids are short lowercase alphanumerics.
ENGINE_ID_RE = re.compile(r"^[a-z][a-z0-9]{1,14}$")
PLUGIN_FOLDER_RE = re.compile(r"^tts_[a-z][a-z0-9]{1,14}$")

# Studio owns which engines count as bundled. A manifest never decides this.
BUILT_IN_ENGINE_IDS = frozenset({"mixed"})

# Bundled engines Studio verifies in the background at first start and turns on
# when the check passes (#635, ADR-0016). Studio owns this list for the same
# reason as above: an installed plugin must never opt itself in to running its
# self-test at every boot.
FIRST_START_ENGINE_IDS = frozenset({"xtts"})


def is_valid_engine_id(value: object) -> bool:
    return isinstance(value, str) and ENGINE_ID_RE.fullmatch(value) is not None


def is_valid_plugin_folder(value: object) -> bool:
    return isinstance(value, str) and PLUGIN_FOLDER_RE.fullmatch(value) is not None


def is_built_in(engine_id: object) -> bool:
    return isinstance(engine_id, str) and engine_id in BUILT_IN_ENGINE_IDS


def is_first_start_engine(engine_id: object) -> bool:
    return isinstance(engine_id, str) and engine_id in FIRST_START_ENGINE_IDS
