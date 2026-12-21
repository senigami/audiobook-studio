"""FakeStudioPluginContext lets plugin code run with no Studio behind it."""

from __future__ import annotations

import inspect
import subprocess
import sys
from pathlib import Path

from studio_plugin_sdk.context import StudioPluginContext
from studio_plugin_sdk.testing import FakeStudioPluginContext

ROOT = Path(__file__).resolve().parents[2]


def _public_methods(cls) -> set[str]:
    return {n for n, _ in inspect.getmembers(cls, inspect.isfunction) if not n.startswith("_")}


def test_fake_overrides_every_public_context_method():
    # An un-overridden method would fall through to a late app.* import.
    for name in _public_methods(StudioPluginContext):
        assert name in FakeStudioPluginContext.__dict__, f"{name} is not overridden by the fake"


def test_fake_imports_no_app_module():
    code = (
        "import sys\n"
        "import studio_plugin_sdk.testing\n"
        "bad = [m for m in sys.modules if m == 'app' or m.startswith('app.')]\n"
        "assert not bad, bad\n"
    )
    result = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr


def test_a_plugin_style_call_runs_against_the_fake():
    def handler(ctx, job_id: str, profile: str) -> float:
        speed = ctx.get_voice_settings(profile)["speed"]
        wavs = ctx.get_speaker_wavs(profile)
        rc = ctx.generate_via_bridge("myeng", "Hello", Path("/tmp/o.wav"), profile_name=profile, speed=speed)
        ctx.update_job_progress(job_id, status="done", progress=1.0)
        return speed if rc == 0 and wavs else -1.0

    fake = FakeStudioPluginContext("myeng")
    fake.voice_settings["narrator"] = {"speed": 1.25}
    fake.speaker_wavs["narrator"] = ["/v/narrator/a.wav"]

    assert handler(fake, "job1", "narrator") == 1.25
    assert fake.job_progress["job1"] == {"status": "done", "progress": 1.0}
    name, args, kwargs = fake.calls[0]
    assert name == "generate_via_bridge" and kwargs["speed"] == 1.25
