"""#525: cancelling a chapter stops the lines already rendering.

The chapter's ``on_cancel`` only set the shared stop event, which a child
already inside the engine never reads, and the orchestrator freed the
chapter's slot at once, so the next chapter could start while the engine
still rendered the cancelled lines.
"""
from __future__ import annotations

from unittest.mock import MagicMock, patch

from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.tasks.segment_synthesis import ChapterSynthesisTask, SegmentSynthesisTask


def _child(parent: ChapterSynthesisTask, index: int, *, started: bool, finished: bool) -> SegmentSynthesisTask:
    child = SegmentSynthesisTask(
        task_id=f"{parent.task_id}-seg-{index}",
        parent_task_id=parent.task_id,
        engine_id="xtts",
        group={"segments": [{"id": f"s{index}"}], "text_length": 4},
        stop_event=parent.stop_event,
    )
    child.started = started
    child.finished = finished
    return child


def test_chapter_cancel_cancels_children_in_flight_through_the_bridge():
    """R1: before the fix no bridge cancel reached a child in flight."""
    parent = ChapterSynthesisTask(task_id="chap-job", engine_id="xtts", chapter_id="c1")
    parent._children = [
        _child(parent, 0, started=True, finished=True),    # already returned
        _child(parent, 1, started=True, finished=False),   # rendering now
        _child(parent, 2, started=False, finished=False),  # never reached the engine
    ]
    bridge = MagicMock()
    with patch("app.engines.bridge.create_voice_bridge", return_value=bridge):
        parent.on_cancel()

    assert parent.stop_event.is_set()
    bridge.cancel.assert_called_once_with("chap-job-seg-1")


def test_cancel_keeps_a_chapter_slot_until_its_children_return():
    """R1: cancel() released the chapter's slot before the engine stopped.
    The dispatch thread's own finally releases it once run() returns."""
    orchestrator = TaskOrchestrator(progress_service=MagicMock(), voice_bridge=MagicMock())
    parent = ChapterSynthesisTask(task_id="chap-slot", engine_id="xtts", chapter_id="c1")
    orchestrator._active["chap-slot"] = parent

    with patch("app.orchestration.scheduler.orchestrator.release_task_resources") as release, \
         patch("app.engines.bridge.create_voice_bridge", return_value=MagicMock()), \
         patch.object(orchestrator, "_publish"):
        assert orchestrator.cancel("chap-slot") is True

    release.assert_not_called()


def test_cancel_still_frees_a_plain_task_slot_at_once():
    """Control: tasks that are not chapter fan-outs keep the early release."""
    orchestrator = TaskOrchestrator(progress_service=MagicMock(), voice_bridge=MagicMock())
    task = MagicMock()
    task.is_chapter_fanout = False
    task.resource_claim = None
    orchestrator._active["plain"] = task

    with patch("app.orchestration.scheduler.orchestrator.release_task_resources") as release, \
         patch.object(orchestrator, "_publish"):
        assert orchestrator.cancel("plain") is True

    release.assert_called_once()
