"""#337: queue rows carry a ``kind`` apart from ``engine``.

``engine`` used to double as the job kind (voice_test, voice_build, audiobook,
mixed, api_synthesis), so a gateway job could not carry its real engine id
without leaving the History "API" filter, and its first queue.items frame had
``engine: null``. Now every queue.items frame and queue row carries ``kind``
and a gateway job's ``engine`` is the real engine id.

Mock boundary (R2): only the websocket broadcaster and the voice bridge are
fakes; the real ProgressService, orchestrator ``_publish``, state store,
processing_queue and event builders run against the isolated test database.
Frames are the real contract-shaped envelopes (R3).
"""
from __future__ import annotations

import time
from unittest.mock import MagicMock

import pytest

from app.api.contracts.events import build_queue_item_status_event
from app.db.job_kind import kind_for_task_type, resolve_job_kind
from app.db.queue import get_queue, upsert_queue_row
from app.db.state import Job, clear_all_jobs, get_jobs, put_job
from app.orchestration.progress.service import (
    ProgressService,
    estimate_eta_seconds,
    reconcile_work_item,
    reset_progress_service,
    set_progress_service,
)
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.orchestration.tasks.base import TaskContext


def _queue_items(frames: list[dict], job_id: str) -> list[dict]:
    return [
        f["payload"] for f in frames
        if f.get("topic") == "queue.items"
        and f.get("eventKind") == "queue_item_status"
        and (f.get("ids") or {}).get("jobId") == job_id
    ]


@pytest.fixture
def harness():
    frames: list[dict] = []
    service = ProgressService(
        reconcile_fn=reconcile_work_item,
        eta_fn=estimate_eta_seconds,
        broadcaster=lambda *, payload, channel="jobs": frames.append(payload),
    )
    set_progress_service(service)
    clear_all_jobs()
    orch = TaskOrchestrator(progress_service=service, voice_bridge=MagicMock())
    yield orch, frames
    clear_all_jobs()
    reset_progress_service()


def test_gateway_job_frames_carry_kind_api_synthesis_and_real_engine(harness):
    orch, frames = harness
    ctx = TaskContext(
        task_id="api-1", task_type="api_synthesis",
        payload={"engine_id": "xtts", "script_text": "Hello there."},
    )

    orch._publish(context=ctx, status="queued", message="Queued.")
    orch._publish(context=ctx, status="running", progress=0.5, started_at=time.time())

    items = _queue_items(frames, "api-1")
    assert items, "the gateway job must emit queue.items frames"
    first = items[0]
    assert first["kind"] == "api_synthesis"
    assert first["engine"] == "xtts", "the first frame names the real engine, never null"
    assert all(i["kind"] == "api_synthesis" and i["engine"] == "xtts" for i in items)

    row = get_jobs()["api-1"]
    assert (row.engine, row.kind) == ("xtts", "api_synthesis")


def test_ui_job_frames_keep_their_engine_and_gain_a_kind(harness):
    orch, frames = harness
    now = time.time()
    put_job(Job(id="test-1", engine="voice_test", kind="voice_test", status="queued", created_at=now, chapter_file=""))
    put_job(Job(id="chap-1", engine="xtts", status="queued", created_at=now, chapter_file="c.txt"))

    orch._publish(context=TaskContext(task_id="test-1", task_type="sample_test", payload={}), status="running", progress=0.2)
    orch._publish(context=TaskContext(task_id="chap-1", task_type="synthesis", payload={"engine_id": "xtts"}), status="running", progress=0.2)

    test_items = _queue_items(frames, "test-1")
    chap_items = _queue_items(frames, "chap-1")
    assert test_items and chap_items
    assert (test_items[-1]["engine"], test_items[-1]["kind"]) == ("voice_test", "voice_test")
    assert (chap_items[-1]["engine"], chap_items[-1]["kind"]) == ("xtts", "synthesis")


def test_builder_always_emits_a_kind():
    frame = build_queue_item_status_event(
        job_id="j", status="queued", progress=0.0, confidence=0.0, engine="audiobook",
    )
    assert frame["payload"]["kind"] == "assembly"
    frame = build_queue_item_status_event(
        job_id="j", status="queued", progress=0.0, confidence=0.0, engine="xtts", kind="api_synthesis",
    )
    assert (frame["payload"]["engine"], frame["payload"]["kind"]) == ("xtts", "api_synthesis")


def test_queue_rows_carry_kind_from_the_legacy_engine_column():
    upsert_queue_row("asm-kind-1", status="queued", custom_title="Book", engine="audiobook")
    upsert_queue_row("vb-kind-1", status="queued", custom_title="Voice", engine="voice_build")
    rows = {r["id"]: r for r in get_queue() if r["id"] in {"asm-kind-1", "vb-kind-1"}}
    assert rows["asm-kind-1"]["kind"] == "assembly"
    assert rows["vb-kind-1"]["kind"] == "voice_build"


def test_job_rows_without_a_stored_kind_read_one_back(harness):
    put_job(Job(id="old-api", engine="api_synthesis", status="done", created_at=time.time(), chapter_file=""))
    assert get_jobs()["old-api"].kind == "api_synthesis"


@pytest.mark.parametrize(("kind", "engine", "expected"), [
    (None, "audiobook", "assembly"),
    (None, "voice_test", "voice_test"),
    (None, "voice_build", "voice_build"),
    (None, "voice_ab_test", "voice_ab_test"),
    (None, "api_synthesis", "api_synthesis"),
    (None, "mixed", "mixed"),
    (None, "xtts", "synthesis"),
    (None, None, "synthesis"),
    ("api_synthesis", "xtts", "api_synthesis"),
    ("not-a-kind", "voice_test", "voice_test"),
])
def test_resolve_job_kind(kind, engine, expected):
    assert resolve_job_kind(kind=kind, engine=engine) == expected


@pytest.mark.parametrize(("task_type", "engine_id", "expected"), [
    ("api_synthesis", "xtts", "api_synthesis"),
    ("synthesis", "xtts", "synthesis"),
    ("synthesis", None, "synthesis"),
    # A synthesis task on the mixed engine gets the kind a route-created row has.
    ("synthesis", "mixed", "mixed"),
    ("assembly", None, "assembly"),
    ("sample_test", "xtts", "voice_test"),
    ("sample_build", None, "voice_build"),
    ("something_new", None, "synthesis"),
])
def test_kind_for_task_type(task_type, engine_id, expected):
    assert kind_for_task_type(task_type, engine_id) == expected


def test_first_seen_mixed_chapter_row_is_kind_mixed(harness):
    """A recovered chapter task whose row is gone is re-created by the
    first-seen put_job; it must keep the mixed kind (finalizing hold, label)."""
    orch, frames = harness
    ctx = TaskContext(task_id="mixed-1", task_type="synthesis", payload={"engine_id": "mixed"})

    orch._publish(context=ctx, status="queued", message="Queued.")

    row = get_jobs()["mixed-1"]
    assert (row.engine, row.kind) == ("mixed", "mixed")
    assert _queue_items(frames, "mixed-1")[0]["kind"] == "mixed"
