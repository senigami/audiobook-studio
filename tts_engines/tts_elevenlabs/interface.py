"""Public ElevenLabs plugin interface.

Studio loads this module from the manifest-declared entrypoints. Internal
implementation lives under ``plugin/``.
"""

from __future__ import annotations

from .plugin.server.engine import ElevenLabsPlugin
from .plugin.studio.app_adapter import ElevenLabsVoiceEngine

__all__ = [
    "ElevenLabsPlugin",
    "ElevenLabsVoiceEngine",
]
