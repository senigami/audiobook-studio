import pytest
from unittest.mock import MagicMock, patch
from app.orchestration.tasks.base import StudioTask, TaskContext, TaskResult
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.jobs.registry import JobHandlerRegistry

class MockTask(StudioTask):
    def __init__(self, task_id, engine_id="mock_engine"):
        self.task_id = task_id
        self.engine_id = engine_id
        self.submitted_at = 0
        self.local = False

    @property
    def prefers_local_execution(self):
        return self.local

    def validate(self): pass
    def describe(self):
        return TaskContext(task_id=self.task_id, task_type="mock", payload={"engine_id": self.engine_id})
    def run(self):
        return TaskResult(status="completed", message="task.run called")

@pytest.fixture
def orchestrator():
    ps = MagicMock()
    vb = MagicMock()
    return TaskOrchestrator(progress_service=ps, voice_bridge=vb)

def test_dispatch_uses_registry_handler(orchestrator):
    task = MockTask("test_job", engine_id="registry_engine")

    mock_handler = MagicMock(return_value=("done", "handled by registry"))

    # We need to mock get_handler_registry to return our registry with the handler
    reg = JobHandlerRegistry()
    reg.register_engine("registry_engine", mock_handler)

    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg):
        # We need to mock _reconcile_task and reserve_task_resources because we are testing _dispatch indirectly via submit
        # Or just test _dispatch directly if possible
        context = task.describe()
        result = orchestrator._dispatch(task=task, context=context)

        assert result.status == "completed"
        assert result.message == "handled by registry"
        mock_handler.assert_called_once()

def test_dispatch_falls_back_to_task_run_if_no_handler(orchestrator):
    task = MockTask("test_job", engine_id="unknown_engine")
    # Mark it for local execution so it doesn't fail early in _dispatch
    task.local = True

    reg = JobHandlerRegistry()

    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg):
        context = task.describe()
        result = orchestrator._dispatch(task=task, context=context)

        assert result.status == "completed"
        assert result.message == "task.run called"


class MockBridgeTask(MockTask):
    output_path = None

    def to_bridge_request(self):
        return {"engine_id": self.engine_id, "script_text": "hi", "output_path": self.output_path}


class MockSkipRegistryBridgeTask(MockBridgeTask):
    """Mirrors ``_SyntheticSegmentTask``'s routing contract (W-PAR 008 R1): a
    fan-out child must always route via ``prefers_local_execution``/
    ``to_bridge_request``, never the legacy per-engine registry handler —
    even when its ``engine_id`` happens to have one registered."""

    skip_registry_dispatch = True


def test_fanout_child_bypasses_registry_handler_even_when_engine_has_one(orchestrator):
    """R1: a synthetic fan-out child (skip_registry_dispatch=True) must route
    through the bridge, not a legacy engine handler registered for the same
    engine_id — regardless of registry contents. Before the fix, the registry
    lookup in _dispatch_segment ran unconditionally and won every time an
    engine (e.g. xtts, voxtral) had a legacy handler registered, silently
    dead-coding the isolated per-group bridge path W-PAR 008 built."""
    task = MockSkipRegistryBridgeTask("test_job_fanout", engine_id="registry_engine")

    mock_handler = MagicMock(return_value=("done", "handled by registry"))
    reg = JobHandlerRegistry()
    reg.register_engine("registry_engine", mock_handler)

    orchestrator.voice_bridge.synthesize.return_value = {"status": "ok", "message": "handled by bridge"}

    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg):
        context = task.describe()
        result = orchestrator._dispatch(task=task, context=context)

    mock_handler.assert_not_called()
    orchestrator.voice_bridge.synthesize.assert_called_once()
    assert result.status == "completed"
    assert result.message == "handled by bridge"


def test_normal_task_without_marker_still_uses_registry_handler(orchestrator):
    """Regression control (INV-1): a task with NO skip_registry_dispatch marker
    (the default for every existing task type) must keep using the registry
    handler exactly as before — the bypass is opt-in, not a behavior change
    for anything else."""
    task = MockBridgeTask("test_job_normal", engine_id="registry_engine")
    assert not getattr(task, "skip_registry_dispatch", False)

    mock_handler = MagicMock(return_value=("done", "handled by registry"))
    reg = JobHandlerRegistry()
    reg.register_engine("registry_engine", mock_handler)

    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg):
        context = task.describe()
        result = orchestrator._dispatch(task=task, context=context)

    mock_handler.assert_called_once()
    assert result.status == "completed"
    assert result.message == "handled by registry"


def test_completed_bridge_dispatch_survives_malformed_timing_payload(orchestrator):
    # Audit task 003: stats recording is best-effort bookkeeping — a TypeError
    # while deriving timing from the raw bridge result must not convert a
    # completed synthesis into a failed TaskResult.
    task = MockBridgeTask("test_job_timing", engine_id="bridge_engine")

    orchestrator.voice_bridge.synthesize.return_value = {
        "status": "ok",
        "timing": {
            "engine_activity_started_at": None,
            "chapter_render_started_at": "not-a-timestamp",
            "chapter_render_completed_at": "also-not-a-timestamp",
            "segments": [],
        },
    }

    reg = JobHandlerRegistry()
    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg):
        context = task.describe()
        result = orchestrator._dispatch(task=task, context=context)

    assert result.status == "completed"


def test_failed_segment_retry_writes_failed_entries_with_closed_code(orchestrator):
    """U6: a segment-scoped retry that fails must leave phase='failed' entries
    carrying the closed failure code in active_segments_map, so the editor's
    recovery banner survives a failed retry."""
    class SegTask(MockTask):
        def describe(self):
            return TaskContext(
                task_id=self.task_id, task_type="mock",
                payload={"engine_id": self.engine_id, "segment_ids": ["seg-a", "seg-b"]},
            )

    task = SegTask("retry_job", engine_id="registry_engine")
    handler = MagicMock(return_value=("failed", "Synthesis timed out. (timeout, ref 0123abcd4567)"))
    reg = JobHandlerRegistry()
    reg.register_engine("registry_engine", handler)
    writes = []

    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg), \
         patch("app.db.state.update_job", side_effect=lambda jid, **kw: writes.append((jid, kw))):
        result = orchestrator._dispatch(task=task, context=task.describe())

    assert result.status == "failed"
    maps = [kw["active_segments_map"] for _, kw in writes if kw.get("active_segments_map")]
    assert maps, f"no active_segments_map write on failure: {writes}"
    assert set(maps[-1]) == {"seg-a", "seg-b"}
    assert all(e["phase"] == "failed" and e["reason_code"] == "timeout" for e in maps[-1].values())
    assert "Synthesis timed out" not in str(maps[-1])


def _segment_task(segment_ids, chapter_id=None, ephemeral=False):
    class SegTask(MockTask):
        def describe(self):
            return TaskContext(
                task_id=self.task_id, task_type="mock", chapter_id=chapter_id, ephemeral=ephemeral,
                payload={"engine_id": self.engine_id, "segment_ids": segment_ids},
            )
    return SegTask("retry_job", engine_id="registry_engine")


def _run_with_handler(orchestrator, task, handler_result, segment_rows=None):
    reg = JobHandlerRegistry()
    reg.register_engine("registry_engine", MagicMock(return_value=handler_result))
    writes = []
    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=reg), \
         patch("app.db.state.update_job", side_effect=lambda jid, **kw: writes.append((jid, kw))), \
         patch("app.db.segments.get_chapter_segments", return_value=segment_rows or []):
        result = orchestrator._dispatch(task=task, context=task.describe())
    return result, [kw["active_segments_map"] for _, kw in writes if kw.get("active_segments_map")]


def test_failed_segment_retry_skips_lines_that_rendered_before_the_failure(orchestrator):
    """The mixed handler stops at the first failed group; groups before it are
    done in the DB and must not be named as failed (or re-rendered on retry)."""
    task = _segment_task(["seg-a", "seg-b"], chapter_id="ch1")
    rows = [{"id": "seg-a", "audio_status": "done"}, {"id": "seg-b", "audio_status": "processing"}]
    result, maps = _run_with_handler(
        orchestrator, task, ("failed", "Synthesis timed out. (timeout, ref 0123abcd4567)"), rows,
    )
    assert result.status == "failed"
    assert maps and set(maps[-1]) == {"seg-b"}


def test_cancelled_unscoped_or_fanout_child_dispatch_writes_no_failed_entries(orchestrator):
    cancelled, cancelled_maps = _run_with_handler(
        orchestrator, _segment_task(["seg-a"]), ("cancelled", "Cancelled."),
    )
    assert cancelled.status == "cancelled"
    assert not cancelled_maps
    chapter, chapter_maps = _run_with_handler(
        orchestrator, MockTask("chapter_job", engine_id="registry_engine"), ("failed", "Boom. (timeout, ref 0123abcd4567)"),
    )
    assert chapter.status == "failed"
    assert not any(e.get("phase") == "failed" for m in chapter_maps for e in m.values())
    # A fan-out child's parent owns the map.
    child, child_maps = _run_with_handler(
        orchestrator, _segment_task(["seg-a"], ephemeral=True), ("failed", "Boom. (timeout, ref 0123abcd4567)"),
    )
    assert child.status == "failed"
    assert not any(e.get("phase") == "failed" for m in child_maps for e in m.values())


def test_failure_code_takes_the_last_coded_suffix():
    from app.orchestration.failure_message import failure_code_from_message  # noqa: PLC0415
    assert failure_code_from_message(
        "Voice (made_up, ref ab12) said no. (timeout, ref 0123abcd4567) [Engine: mixed | Kind: synthesis]"
    ) == "timeout"
    assert failure_code_from_message("Voice named timeout failed. [Engine: x]") is None


def test_failure_code_knows_a_used_up_allowance():
    from app.orchestration.failure_message import failure_code_from_message  # noqa: PLC0415
    assert failure_code_from_message(
        "This engine's allowance for this period is used up. (quota_exceeded, ref 0123abcd4567) [Engine: x]"
    ) == "quota_exceeded"



class _LocalSampleTask(MockTask):
    """Shaped like SampleTestTask: runs locally, task_type sample_test."""

    def __init__(self, task_id, engine_id):
        super().__init__(task_id, engine_id=engine_id)
        self.local = True

    def describe(self):
        return TaskContext(
            task_id=self.task_id,
            task_type="sample_test",
            payload={"engine_id": self.engine_id, "speaker_profile": "Narrator"},
        )


@pytest.mark.parametrize("kind", ["voice_build", "voice_test", "sample_build", "sample_test"])
def test_host_registers_no_voice_kind_handlers(tmp_path, kind):
    from types import SimpleNamespace
    from app.jobs import registry as registry_mod

    fresh = JobHandlerRegistry()
    with patch.object(registry_mod, "_registry", fresh), \
         patch("app.core.config.PLUGINS_DIR", tmp_path):
        registry_mod.initialize_default_handlers()

    assert fresh.get_handler(SimpleNamespace(engine="elevenlabs", kind=kind)) is None


def test_sample_task_for_engine_without_handler_runs_its_own_run(orchestrator, tmp_path):
    """An engine with no worker_logic must reach SampleTestTask.run(), which
    synthesises. A host kind handler used to intercept it and report done
    without synthesising when the profile already had a sample."""
    from app.jobs import registry as registry_mod

    fresh = JobHandlerRegistry()
    with patch.object(registry_mod, "_registry", fresh), \
         patch("app.core.config.PLUGINS_DIR", tmp_path):
        registry_mod.initialize_default_handlers()

    task = _LocalSampleTask("sample-1", engine_id="elevenlabs")
    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=fresh):
        result = orchestrator._dispatch(task=task, context=task.describe())

    assert result.status == "completed"
    assert result.message == "task.run called"


@pytest.mark.parametrize("written, expected", [(None, "failed"), (b"", "failed"), (b"audio", "completed")])
def test_an_ok_answer_counts_only_with_a_usable_audio_file(orchestrator, tmp_path, written, expected):
    out = tmp_path / "out.wav"
    task = MockBridgeTask("test_job_output", engine_id="bridge_engine")
    task.output_path = str(out)

    def synthesize(_request):
        if written is not None:
            out.write_bytes(written)
        return {"status": "ok"}

    orchestrator.voice_bridge.synthesize.side_effect = synthesize
    with patch("app.orchestration.scheduler.orchestrator_helpers.get_handler_registry", return_value=JobHandlerRegistry()):
        result = orchestrator._dispatch(task=task, context=task.describe())

    assert result.status == expected
    if expected == "failed":
        assert "left no usable audio file" in result.message
