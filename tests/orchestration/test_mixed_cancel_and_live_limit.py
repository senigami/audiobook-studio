"""Mixed-engine cancel reaches the engine before slots free; live caps hit the right semaphore."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from app.orchestration.scheduler.resources import (
    ResourceClaim,
    get_engine_id_semaphore,
    get_engine_semaphore,
    release_task_resources,
    reserve_task_resources,
)
from app.orchestration.tasks.segment_synthesis import _SyntheticSegmentTask
from app.orchestration.tasks.synthesis import SynthesisTask

BRIDGE = "app.engines.bridge.create_voice_bridge"


def _mixed_synthesis(task_id: str) -> SynthesisTask:
    return SynthesisTask(
        task_id=task_id, engine_id="mixed", script_text="x", output_path="/tmp/x.wav", chapter_id="c1"
    )


def _mixed_child(task_id: str) -> _SyntheticSegmentTask:
    return _SyntheticSegmentTask(
        task_id=task_id, engine_id="mixed", chapter_id="c1", project_id="p1",
        script_entry={"text": "x", "save_path": "/tmp/x.wav"}, chapter_dir="/tmp",
    )


@pytest.mark.parametrize("build", [_mixed_synthesis, _mixed_child], ids=["synthesis", "segment-child"])
def test_mixed_on_cancel_forwards_the_cancel_to_the_engine(build):
    bridge = MagicMock()
    with patch(BRIDGE, return_value=bridge):
        build("mx1").on_cancel()

    bridge.cancel.assert_called_once_with("mx1")


def test_orchestrator_cancels_the_engine_before_releasing_the_mixed_slot(orchestrator):
    events: list[str] = []
    bridge = MagicMock()
    bridge.cancel.side_effect = lambda task_id: events.append("engine-cancel") or True
    task = _mixed_synthesis("mx2")
    with orchestrator._registry_lock:
        orchestrator._active["mx2"] = task

    with patch(BRIDGE, return_value=bridge), patch(
        "app.orchestration.scheduler.orchestrator.release_task_resources",
        side_effect=lambda **_kw: events.append("release"),
    ):
        assert orchestrator.cancel("mx2") is True

    assert events == ["engine-cancel", "release"]


# --- live limit goes to the semaphore it belongs to ------------------------------------


def test_one_engines_live_cap_does_not_throttle_a_sibling_in_the_same_class():
    engine_class = "f4-shared-class"
    live = {"f4-narrow": 1, "f4-wide": 3}

    def claims(engine_id: str, task_id: str) -> dict:
        return {
            "task_id": task_id, "engine_class": engine_class, "engine_id": engine_id,
            "cap": 3, "manifest_max": 3,
        }

    def reserve(engine_id: str, task_id: str) -> bool:
        return bool(reserve_task_resources(task_type="synthesis", resource_claims=claims(engine_id, task_id))["admitted"])

    held = []
    try:
        with patch(
            "app.orchestration.scheduler.cap_default.resolve_live_effective_cap",
            side_effect=lambda engine_id, _max: live[engine_id],
        ):
            for tid in ("w1", "w2"):
                assert reserve("f4-wide", tid)
                held.append(("f4-wide", tid))
            # Two slots are taken by the wide engine; the narrow engine holds none, so its
            # one allowed task must still get in: its cap is 1, not the class's.
            assert reserve("f4-narrow", "n1")
            held.append(("f4-narrow", "n1"))
            # The narrow engine's own cap still holds.
            assert not reserve("f4-narrow", "n2")
    finally:
        for engine_id, tid in held + [("f4-narrow", "n2")]:
            release_task_resources(task_id=tid, resource_claims=claims(engine_id, tid))
        for engine_id in live:
            get_engine_id_semaphore(engine_id, 3).reset()
        get_engine_semaphore(engine_class, 3).reset()
