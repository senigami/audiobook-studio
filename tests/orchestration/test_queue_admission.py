"""Queue admission: a pause parks waiting tasks, reorder sets admission order, submit holds no thread."""
from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from unittest.mock import patch

import pytest

from app.db import add_to_queue, create_chapter, create_project, reorder_queue
from app.orchestration.scheduler import resources
from app.orchestration.scheduler.resources import (
    ResourceClaim,
    get_engine_semaphore,
    set_paused,
)
from app.orchestration.tasks.base import TaskResult

RESERVE = "app.orchestration.scheduler.orchestrator.reserve_task_resources"


def _statuses(progress_service, task_id):
    return [
        c.kwargs["status"]
        for c in progress_service.publish.call_args_list
        if c.kwargs.get("job_id") == task_id
    ]


class _ShortPollEvent(threading.Event):
    """Real Event whose 1 s admission poll is shortened; set/clear/wake semantics are untouched."""

    def wait(self, timeout=None):
        return super().wait(None if timeout is None else min(timeout, 0.02))


@pytest.fixture(autouse=True)
def _short_admission_poll(orchestrator):
    orchestrator._admission_wake = _ShortPollEvent()


def test_resume_readmits_a_task_parked_by_pause(orchestrator, progress_service, make_task, monkeypatch):
    from app.api.routers.generation_queue import resume_queue

    monkeypatch.setattr("app.api.routers.generation_queue.create_orchestrator", lambda: orchestrator)
    parked = threading.Event()

    def publish(**kwargs):
        if kwargs.get("status") == "waiting_for_resources":
            parked.set()

    progress_service.publish.side_effect = publish
    task = make_task(task_id="parked-1", task_type="synthesis")

    set_paused(True)
    try:
        orchestrator.submit(task)
        assert parked.wait(timeout=10)
        task.run.assert_not_called()

        resume_queue()
        assert orchestrator.wait_for_task("parked-1", timeout=10)
    finally:
        set_paused(False)

    task.run.assert_called_once()
    statuses = _statuses(progress_service, "parked-1")
    assert statuses[-1] == "done"
    assert statuses.index("waiting_for_resources") < statuses.index("running")


def test_waiting_chapters_hold_no_request_pool_thread(orchestrator, make_task):
    """50 queued chapters submitted from a 4-thread pool all return at once."""
    tasks = [make_task(task_id=f"wait-{i}", task_type="synthesis") for i in range(50)]
    denied = {"admitted": False, "waiting_reason": "All slots are occupied."}

    try:
        with patch(RESERVE, return_value=denied), ThreadPoolExecutor(max_workers=4) as request_pool:
            futures = [request_pool.submit(orchestrator.submit, t) for t in tasks]
            done, not_done = wait(futures, timeout=10)
            assert not not_done, f"{len(not_done)} submit() calls still hold a pool thread"
            assert not [t for t in threading.enumerate() if t.name.startswith("task-run-")]
    finally:
        for t in tasks:
            orchestrator.cancel(t.task_id)
        for t in tasks:
            orchestrator.wait_for_task(t.task_id, timeout=10)


def test_reorder_changes_which_waiting_chapter_is_admitted_first(orchestrator, progress_service, make_task):
    pid = create_project("Reorder admission")
    ids = [add_to_queue(pid, create_chapter(pid, f"C{i}", "text")) for i in range(2)]
    first_in_line, second_in_line = ids

    engine_class = "reorder-admission-test"
    claim = ResourceClaim(engine_class=engine_class, cap=1, manifest_max=1)
    sem = get_engine_semaphore(engine_class, 1)
    assert sem.try_acquire("slot-holder") == (True, None)

    started: dict[str, threading.Event] = {tid: threading.Event() for tid in ids}
    release = threading.Event()
    tasks = {}
    for tid in ids:
        task = make_task(task_id=tid, task_type="synthesis", resource_claim=claim)

        def run(_tid=tid):
            started[_tid].set()
            release.wait(timeout=10)
            return TaskResult(status="completed")

        task.run.side_effect = run
        tasks[tid] = task

    try:
        orchestrator.submit(tasks[first_in_line])
        orchestrator.submit(tasks[second_in_line])
        assert reorder_queue([second_in_line, first_in_line])

        # An admission pass started by the submits may still be running with the
        # old order. The ranking flips only when a pass starts after the reorder,
        # and passes run one at a time, so releasing after that is deterministic.
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            orchestrator.resume_parked()
            rank = resources._admission_rank
            if rank.get(second_in_line, 99) < rank.get(first_in_line, 99):
                break
            orchestrator._admission_wake.wait(0.01)
        assert resources._admission_rank.get(second_in_line, 99) < resources._admission_rank.get(first_in_line, 99)

        sem.release("slot-holder")
        orchestrator.resume_parked()

        assert started[second_in_line].wait(timeout=10)
        assert not started[first_in_line].is_set()
    finally:
        release.set()
        for tid in ids:
            orchestrator.wait_for_task(tid, timeout=10)
        sem.reset()

    assert started[first_in_line].wait(timeout=10)


def test_a_waiter_that_raises_in_admission_does_not_strand_the_next(orchestrator, progress_service, make_task):
    bad = make_task(task_id="bad-waiter", task_type="synthesis")
    good = make_task(task_id="good-waiter", task_type="synthesis")

    def reserve(*, task_type, resource_claims):
        if resource_claims["task_id"] == "bad-waiter":
            raise RuntimeError("reserve blew up")
        return {"admitted": True}

    with patch(RESERVE, side_effect=reserve), patch(
        "app.orchestration.scheduler.orchestrator.release_task_resources"
    ) as release:
        orchestrator.submit(bad)
        orchestrator.submit(good)
        assert orchestrator.wait_for_task("good-waiter", timeout=10)
        assert orchestrator.wait_for_task("bad-waiter", timeout=10)

    good.run.assert_called_once()
    bad.run.assert_not_called()
    assert _statuses(progress_service, "bad-waiter")[-1] == "failed"
    assert any(c.kwargs["task_id"] == "bad-waiter" for c in release.call_args_list)


def test_submit_and_wait_timeout_cancels_the_task(orchestrator, make_task):
    task = make_task(task_id="slow-1", task_type="synthesis")
    denied = {"admitted": False, "waiting_reason": "All slots are occupied."}
    with patch(RESERVE, return_value=denied):
        with pytest.raises(TimeoutError):
            orchestrator.submit_and_wait(task, timeout=0.01)
        assert orchestrator.wait_for_task("slow-1", timeout=10)

    task.on_cancel.assert_called_once()
    task.run.assert_not_called()
