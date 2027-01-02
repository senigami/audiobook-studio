"""The SDK offers no voice-job delegation.

``run_voice_job`` handed ``job.extra`` (a dict) to a handler that reads job
attributes, so it failed for any caller, and no task ever reached it.
"""

from __future__ import annotations

import json
from pathlib import Path

from studio_plugin_sdk.context import StudioPluginContext
from studio_plugin_sdk.testing import FakeStudioPluginContext

XTTS = Path(__file__).resolve().parents[2] / "tts_engines" / "tts_xtts"


def test_context_and_fake_have_no_run_voice_job():
    assert not hasattr(StudioPluginContext, "run_voice_job")
    assert not hasattr(FakeStudioPluginContext, "run_voice_job")


def test_xtts_registers_no_voice_kind_handlers():
    manifest = json.loads((XTTS / "manifest.json").read_text(encoding="utf-8"))
    kinds = manifest.get("worker_logic", {}).get("kind_handlers", {})
    assert not {"voice_build", "voice_test", "voice_task"} & set(kinds)
    assert not (XTTS / "plugin" / "studio" / "voice_adapter.py").exists()
    assert "voice_job_dispatch_adapter" not in (XTTS / "interface.py").read_text(encoding="utf-8")
