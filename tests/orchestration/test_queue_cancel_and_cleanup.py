"""Cancel landing before the waiter exists, revived-row repair, dispatch cleanup, singleton race."""
from __future__ import annotations

import threading
from unittest.mock import MagicMock, patch

import pytest

from app.db.state import Job, clear_all_jobs, get_jobs, put_job
from app.orchestration.scheduler.resources import (
    ResourceClaim,
    get_engine_id_semaphore,
    get_engine_semaphore,
    reserve_task_resources,
)
from app.orchestration.tasks.base import TaskResult

RESERVE = "app.orchestration.scheduler.orchestrator.reserve_task_resources"


def _seed_job(job_id: str) -> None:
    clear_all_jobs()
    put_job(Job(id=job_id, engine="xtts", status="queued", created_at=1.0, chapter_file="c.txt"))


def _statuses(progress_service) -> list[str]:
    return [c.kwargs["status"] for c in progress_service.publish.call_args_list]


class _Boom(BaseException):
    """Not an Exception: ``except Exception`` in the dispatch loop does not catch it."""


# --- cancel between reconcile and waiter registration ---------------------------------


def test_cancel_during_reconcile_ends_cancelled_and_never_runs(orchestrator, progress_service, make_task):
    _seed_job("rc1")
    task = make_task("rc1", task_type="synthesis")
    cancelled = {}
    real_reconcile = orchestrator._reconcile_task

    def reconcile(context):
        result = real_reconcile(context)
        cancelled["result"] = orchestrator.cancel("rc1")
        return result

    with patch.object(orchestrator, "_reconcile_task", side_effect=reconcile):
        orchestrator.submit_and_wait(task, timeout=10)

    assert cancelled["result"] is True
    task.run.assert_not_called()
    assert "cancelled" in _statuses(progress_service)
    assert get_jobs()["rc1"].status == "cancelled"
    assert not orchestrator._waiting and not orchestrator._active and not orchestrator._pending


def test_cancel_during_reconcile_beats_a_reuse_decision(orchestrator, progress_service, make_task):
    _seed_job("rc2")
    task = make_task("rc2", task_type="synthesis")

    def reconcile(context):
        assert orchestrator.cancel("rc2") is True
        return {"decision": "reuse"}

    with patch.object(orchestrator, "_reconcile_task", side_effect=reconcile):
        orchestrator.submit_and_wait(task, timeout=10)

    assert "done" not in _statuses(progress_service)
    assert get_jobs()["rc2"].status == "cancelled"
    assert not orchestrator._waiting


def test_reconcile_failure_leaves_no_waiter_behind(orchestrator, make_task):
    _seed_job("rc3")
    task = make_task("rc3", task_type="synthesis")

    with patch.object(orchestrator, "_reconcile_task", side_effect=RuntimeError("reconcile blew up")):
        with pytest.raises(RuntimeError):
            orchestrator.submit(task)

    assert not orchestrator._waiting


# --- revived cancelled row is repaired through ProgressService -------------------------


def test_repair_of_a_revived_cancelled_row_goes_through_progress_service(orchestrator, progress_service, make_task):
    _seed_job("rv1")
    task = make_task("rv1", task_type="synthesis")
    task.is_chapter_fanout = True
    seen = {}

    def run(*_a, **_k):
        assert orchestrator.cancel("rv1") is True
        orchestrator._publish(context=task.describe.return_value, status="preparing", reason_code="pre_load_eta")
        seen["frames_before_tail"] = len(progress_service.publish.call_args_list)
        return TaskResult(status="cancelled", message="Chapter render cancelled.")

    task.run.side_effect = run
    orchestrator.submit_and_wait(task, timeout=10)

    tail = progress_service.publish.call_args_list[seen["frames_before_tail"]:]
    assert [c.kwargs["status"] for c in tail] == ["cancelled"]
    assert tail[0].kwargs["job_id"] == "rv1"
    assert tail[0].kwargs["reason_code"] == "cancelled_ok"
    assert get_jobs()["rv1"].status == "cancelled"


# --- dispatch cleanup in a finally, stale FIFO waiter forgotten -------------------------


def _admitted_claim(engine_class: str, engine_id: str) -> tuple[ResourceClaim, dict]:
    claim = ResourceClaim(engine_class=engine_class, cap=1, engine_id=engine_id, manifest_max=1)
    claim_dict = {"engine_class": engine_class, "cap": 1, "engine_id": engine_id, "manifest_max": 1}
    return claim, claim_dict


@pytest.mark.parametrize("error", [RuntimeError("publish blew up"), _Boom()], ids=["exception", "base-exception"])
def test_dispatch_failure_releases_slot_and_pops_registry(orchestrator, make_task, error):
    engine_class, engine_id = "cleanup-class", "cleanup-engine"
    claim, claim_dict = _admitted_claim(engine_class, engine_id)
    task = make_task("cl1", task_type="synthesis", resource_claim=claim)
    claim_dict["task_id"] = "cl1"
    assert reserve_task_resources(task_type="synthesis", resource_claims=claim_dict)["admitted"]
    with orchestrator._registry_lock:
        orchestrator._active["cl1"] = task
    sem = get_engine_semaphore(engine_class, 1)
    id_sem = get_engine_id_semaphore(engine_id, 1)
    assert sem.active_count == 1

    try:
        with patch.object(orchestrator, "_publish", side_effect=error):
            with pytest.raises(type(error)):
                orchestrator._dispatch_admitted(
                    task=task,
                    context=task.describe(),
                    claim_dict=claim_dict,
                    preparing_message="m",
                    preparing_reason_code="new_work",
                )
        assert sem.active_count == 0
        assert id_sem.active_count == 0
        assert "cl1" not in orchestrator._active
    finally:
        sem.reset()
        id_sem.reset()


def test_cancelled_waiter_is_forgotten_so_it_cannot_block_the_next_task(orchestrator, make_task):
    engine_class, engine_id = "stale-class", "stale-engine"
    claim, _ = _admitted_claim(engine_class, engine_id)
    sem = get_engine_semaphore(engine_class, 1)
    id_sem = get_engine_id_semaphore(engine_id, 1)
    assert sem.try_acquire("holder") == (True, None)
    waiter = make_task("stale-w", task_type="synthesis", resource_claim=claim)

    try:
        # Drive the admission pass by hand so each step is ordered, not timed.
        with patch.object(orchestrator, "_ensure_admission_thread_locked"):
            orchestrator.submit(waiter)
        orchestrator._admission_pass(list(orchestrator._pending.values()))
        assert "stale-w" in sem._waiters  # denied, so it holds a place in line

        assert orchestrator.cancel("stale-w") is True
        orchestrator._admission_pass(list(orchestrator._pending.values()))
        assert orchestrator.wait_for_task("stale-w", timeout=10)

        sem.release("holder")
        assert sem.try_acquire("next-task") == (True, None), "a dead waiter still holds the front of the line"
    finally:
        sem.reset()
        id_sem.reset()


# --- create_orchestrator singleton --------------------------------------------------------


def test_concurrent_create_orchestrator_returns_one_instance():
    import app.orchestration.scheduler.orchestrator as orch_mod

    orch_mod._GLOBAL_ORCHESTRATOR = None
    barrier = threading.Barrier(2, timeout=1.0)

    def progress_service():
        # Both threads meet here while construction is under way; a lock keeps the second out.
        try:
            barrier.wait()
        except threading.BrokenBarrierError:
            pass
        return MagicMock()

    results: list = []
    with patch.object(orch_mod, "get_progress_service", side_effect=progress_service), patch.object(
        orch_mod, "create_voice_bridge", return_value=MagicMock()
    ):
        threads = [threading.Thread(target=lambda: results.append(orch_mod.create_orchestrator())) for _ in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(10)

    assert len(results) == 2
    assert results[0] is results[1]
