"""AssemblyTask.run() is the live assembly path: real ffmpeg output, and a
cancel that stops the encoder and leaves no partial files behind."""
import json
import queue
import shutil
import subprocess
import threading
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.core.config import get_chapter_dir, get_project_m4b_dir
from app.db.chapters import create_chapter, update_chapter
from app.db.projects import create_project
from app.orchestration.scheduler.orchestrator import TaskOrchestrator
from app.jobs.registry import get_handler_registry, initialize_default_handlers
from app.orchestration.tasks.assembly import AssemblyTask
from app.orchestration.tasks.base import TaskResult

client = TestClient(app)

needs_ffmpeg = pytest.mark.skipif(
    not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg/ffprobe not installed"
)


@pytest.fixture
def production_handlers():
    """Wire the job-handler registry the way app boot does, then restore it."""
    reg = get_handler_registry()
    saved = (dict(reg._engine_handlers), dict(reg._kind_handlers))
    reg.clear()
    initialize_default_handlers()
    yield reg
    reg.clear()
    reg._engine_handlers.update(saved[0])
    reg._kind_handlers.update(saved[1])


def _tone(path: Path, freq: int, seconds: float = 1.0) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=frequency={freq}:duration={seconds}", str(path)],
        check=True,
        timeout=30,
    )


def _probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_chapters", "-show_streams", "-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )
    return json.loads(out.stdout)


def _project_with_chapters(name: str, titles: list[str]) -> str:
    pid = create_project(name)
    for i, title in enumerate(titles):
        cid = create_chapter(pid, title)
        chap_dir = get_chapter_dir(pid, cid)
        (chap_dir / "chapter.wav").parent.mkdir(parents=True, exist_ok=True)
        (chap_dir / "chapter.wav").write_bytes(b"RIFF")
        update_chapter(cid, audio_status="done", audio_file_path="chapter.wav")
    return pid


def test_assemble_route_runs_task_and_hands_assembly_only_this_projects_chapters(clean_db, monkeypatch, production_handlers):
    pid = _project_with_chapters("Book A", ["Alpha", "Beta"])
    # A second project whose chapters share the same file names must not bleed in.
    _project_with_chapters("Book B", ["Other One", "Other Two"])

    progress = MagicMock()
    progress.reconcile.return_value = {"decision": "queue", "artifact_state": "missing"}
    orchestrator = TaskOrchestrator(progress_service=progress, voice_bridge=MagicMock())
    monkeypatch.setattr("app.api.routers.projects_assembly.create_orchestrator", lambda: orchestrator)
    assemble = MagicMock(return_value=0)

    with patch("app.engines.audiobook_utils.assemble_audiobook", assemble), \
         patch("app.orchestration.scheduler.orchestrator.reserve_task_resources", return_value={"admitted": True}), \
         patch("app.orchestration.scheduler.orchestrator.release_task_resources"):
        response = client.post(f"/api/projects/{pid}/assemble")
        assert orchestrator.wait_for_task(response.json()["job_id"], timeout=30)

    assert response.status_code == 200
    assemble.assert_called_once()
    args, kwargs = assemble.call_args
    chapters = kwargs["chapters"] if "chapters" in kwargs else args[8]
    assert [c["title"] for c in chapters] == ["Alpha", "Beta"]
    assert all(pid in str(c["filename"]) for c in chapters)
    assert Path(kwargs["output_m4b"] if "output_m4b" in kwargs else args[2]).parent == get_project_m4b_dir(pid)


def test_orchestrator_dispatch_executes_assembly_task_run(clean_db, monkeypatch, production_handlers):
    pid = _project_with_chapters("Dispatch", ["One"])
    progress = MagicMock()
    progress.reconcile.return_value = {"decision": "queue", "artifact_state": "missing"}
    orchestrator = TaskOrchestrator(progress_service=progress, voice_bridge=MagicMock())
    monkeypatch.setattr("app.api.routers.projects_assembly.create_orchestrator", lambda: orchestrator)

    with patch.object(AssemblyTask, "run", autospec=True, return_value=TaskResult(status="completed")) as run, \
         patch("app.orchestration.scheduler.orchestrator.reserve_task_resources", return_value={"admitted": True}), \
         patch("app.orchestration.scheduler.orchestrator.release_task_resources"):
        response = client.post(f"/api/projects/{pid}/assemble")
        assert orchestrator.wait_for_task(response.json()["job_id"], timeout=30)

    assert response.status_code == 200
    assert run.call_count == 1
    assert run.call_args.args[0].task_id == response.json()["job_id"]


def test_run_creates_the_books_folder_when_it_is_missing(clean_db):
    """The demo book is restored without an m4b folder, so its first assembly failed."""
    pid = create_project("Restored")
    m4b_dir = get_project_m4b_dir(pid)
    shutil.rmtree(m4b_dir)

    def encode(*, output_m4b, **_kwargs):
        Path(output_m4b).write_bytes(b"book")
        return 0

    with patch("app.engines.audiobook_utils.assemble_audiobook", side_effect=encode):
        result = AssemblyTask(
            task_id="restored", output_path=m4b_dir / "book.m4b", project_id=pid, book_title="Restored", chapters=[],
        ).run()

    assert result.status == "completed", result.message


class _FakeEncoder:
    """Stands in for the ffmpeg subprocess: blocks until terminated."""

    def __init__(self, argv, **kwargs):
        self.argv = argv
        self.returncode = None
        self._lines: queue.Queue = queue.Queue()
        self.pid = None
        self.terminated = False
        Path(argv[-1]).write_bytes(b"partial encode")
        FakeEncoderControl.started.set()
        outer = self

        class _Stdout:
            def read(self, _n):
                return outer._lines.get()

        self.stdout = _Stdout()

    def poll(self):
        return self.returncode

    def terminate(self):
        self.terminated = True
        self.returncode = -15
        self._lines.put(b"")

    def kill(self):
        self.terminate()

    def wait(self, timeout=None):
        return self.returncode


class FakeEncoderControl:
    started = threading.Event()


def test_cancel_during_encode_stops_encoder_and_leaves_no_files(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    FakeEncoderControl.started = threading.Event()
    chapter = tmp_path / "chapters" / "one.wav"
    chapter.parent.mkdir()
    chapter.write_bytes(b"RIFF")
    out = tmp_path / "m4b" / "book.m4b"
    out.parent.mkdir()
    cover = tmp_path / "cover.jpg"
    cover.write_bytes(b"jpg")
    task = AssemblyTask(
        task_id="cancel-1",
        output_path=out,
        book_title="Book",
        chapters=[{"filename": str(chapter), "title": "One"}],
        cover_path=cover,
    )
    launched: list[_FakeEncoder] = []
    real_popen = subprocess.Popen

    def popen(argv, **kwargs):
        if argv[0] == "ffprobe":
            return real_popen(argv, **kwargs)
        enc = _FakeEncoder(argv, **kwargs)
        launched.append(enc)
        return enc

    results = []
    with patch("studio_plugin_sdk.proc.subprocess.Popen", popen), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=1.0):
        runner = threading.Thread(target=lambda: results.append(task.run()), daemon=True)
        runner.start()
        assert FakeEncoderControl.started.wait(timeout=10), "encoder never launched"
        task.on_cancel()
        runner.join(timeout=10)

    assert not runner.is_alive()
    assert launched[0].terminated
    assert results[0].status == "cancelled"
    assert not out.exists()
    assert list(out.parent.iterdir()) == []


def test_on_cancel_before_run_removes_temporary_output_only_and_run_reports_cancelled(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    out = tmp_path / "book.m4b"
    out.write_bytes(b"finished earlier")
    temp = tmp_path / "book.m4b.part"
    temp.write_bytes(b"half")
    task = AssemblyTask(task_id="cancel-2", output_path=out, book_title="Book", chapters=[])

    task.on_cancel()

    assert not temp.exists()
    assert out.exists()
    assert task.run().status == "cancelled"


def test_stale_short_cache_newer_than_source_is_reencoded(tmp_path):
    import os

    from app.engines.audiobook_utils import assemble_audiobook

    chapter = tmp_path / "chapters" / "c1" / "chapter.wav"
    chapter.parent.mkdir(parents=True)
    chapter.write_bytes(b"RIFF")
    m4b_dir = tmp_path / "m4b"
    m4b_dir.mkdir()
    stale = m4b_dir / "c1_chapter.m4a"
    stale.write_bytes(b"short cache")
    future = chapter.stat().st_mtime + 100
    os.utime(stale, (future, future))
    out = m4b_dir / "book.m4b"
    encoded: list[list[str]] = []

    def runner(cmd, on_output, cancel_check, env=None):
        Path(cmd[-1]).write_bytes(b"encoded")
        if "-f" in cmd and "ipod" in cmd:
            encoded.append(cmd)
        return 0

    def duration(path):
        return 0.5 if Path(path) == stale else 3.0

    with patch("app.engines.proc_utils.run_cmd_stream", runner), \
         patch("app.engines.audio_ops.get_audio_duration", duration):
        rc = assemble_audiobook(
            m4b_dir, "Book", out, lambda _l: None, lambda: False,
            chapters=[{"filename": str(chapter), "title": "One"}],
        )

    assert rc == 0
    assert any(str(chapter) in cmd for cmd in encoded), "the short cache was reused instead of re-encoded"


def test_failed_encode_leaves_no_cache_file(tmp_path):
    from app.engines.audiobook_utils import assemble_audiobook

    chapter = tmp_path / "chapters" / "one.wav"
    chapter.parent.mkdir()
    chapter.write_bytes(b"RIFF")
    m4b_dir = tmp_path / "m4b"
    m4b_dir.mkdir()

    def failing_encoder(cmd, on_output, cancel_check, env=None):
        Path(cmd[-1]).write_bytes(b"truncated")
        return 1

    with patch("app.engines.proc_utils.run_cmd_stream", failing_encoder), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        rc = assemble_audiobook(
            m4b_dir, "Book", m4b_dir / "book.m4b", lambda _l: None, lambda: False,
            chapters=[{"filename": str(chapter), "title": "One"}],
        )

    assert rc == 1
    assert list(m4b_dir.iterdir()) == []


def test_recovery_fails_interrupted_assembly_and_removes_only_temporary_files(clean_db):
    from app.db.queue import get_queue, upsert_queue_row
    from app.orchestration.progress.service import get_progress_service
    from app.orchestration.scheduler.recovery import load_recoverable_task_contexts
    from app.orchestration.tasks.assembly import INTERRUPTED_MESSAGE

    pid = create_project("Crash Book")
    m4b_dir = get_project_m4b_dir(pid)
    m4b_dir.mkdir(parents=True, exist_ok=True)
    (m4b_dir / "Crash Book_x_2026.m4b.part").write_bytes(b"half a book")
    (m4b_dir / "chapters_one.m4a.part").write_bytes(b"half a cache")
    finished = m4b_dir / "Finished Book.m4b"
    finished.write_bytes(b"finished")
    cache = m4b_dir / "chapters_two.m4a"
    cache.write_bytes(b"finished cache")
    upsert_queue_row("crashjob1", project_id=pid, status="running", custom_title="Crash Book", engine="audiobook")

    contexts = load_recoverable_task_contexts()
    assert [c.task_type for c in contexts if c.task_id == "crashjob1"] == ["assembly"]
    orchestrator = TaskOrchestrator(progress_service=get_progress_service(), voice_bridge=MagicMock())
    with patch.object(TaskOrchestrator, "submit") as submit:
        orchestrator.recover(contexts=contexts)

    submit.assert_not_called()
    row = next(r for r in get_queue() if r["id"] == "crashjob1")
    assert row["status"] == "failed"
    assert row["error"] == INTERRUPTED_MESSAGE
    assert sorted(p.name for p in m4b_dir.iterdir()) == ["Finished Book.m4b", "chapters_two.m4a"]


def _mux_failing_runner(exit_code, line="Error muxing the output: disk full\n"):
    """Fake run_cmd_stream: encodes succeed; the final mux writes bytes then exits nonzero."""

    def runner(cmd, on_output, cancel_check, env=None):
        Path(cmd[-1]).write_bytes(b"partial bytes")
        if "concat" in cmd:
            on_output(line)
            return exit_code
        return 0

    return runner


def _assembly_task(tmp_path, cover=None):
    chapter = tmp_path / "chapters" / "one.wav"
    chapter.parent.mkdir(exist_ok=True)
    chapter.write_bytes(b"RIFF")
    out_dir = tmp_path / "m4b"
    out_dir.mkdir(exist_ok=True)
    return AssemblyTask(
        task_id="mux1", output_path=out_dir / "book.m4b", book_title="Book",
        chapters=[{"filename": str(chapter), "title": "One"}], cover_path=cover,
    ), out_dir


def test_failed_mux_leaves_no_book_and_reports_why(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    task, out_dir = _assembly_task(tmp_path)
    relayed: list[str] = []
    task._output_sink = relayed.append

    with patch("app.engines.proc_utils.run_cmd_stream", _mux_failing_runner(255)), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        result = task.run()

    assert result.status == "failed"
    assert "255" in result.message and "disk full" in result.message
    assert any("disk full" in line for line in relayed)
    # Only the finished chapter cache survives; no book and no temporary file.
    assert [p.name for p in out_dir.iterdir()] == ["chapters_one.m4a"]


def test_failure_message_carries_no_filesystem_path(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    task, _ = _assembly_task(tmp_path)
    relayed: list[str] = []
    task._output_sink = relayed.append
    line = "/Users/jane/studio/projects/p1/chapters/one.wav: Invalid data found when processing input\n"

    with patch("app.engines.proc_utils.run_cmd_stream", _mux_failing_runner(1, line)), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        result = task.run()

    assert result.status == "failed"
    assert "Invalid data found" in result.message
    assert "/Users" not in result.message and "jane" not in result.message
    assert any("/Users/jane" in relayed_line for relayed_line in relayed)


def test_run_leaves_no_bookkeeping_file_beside_the_book(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    task, out_dir = _assembly_task(tmp_path)
    seen_during_mux: list[str] = []

    def runner(cmd, on_output, cancel_check, env=None):
        Path(cmd[-1]).write_bytes(b"encoded")
        if "concat" in cmd:
            seen_during_mux.extend(p.name for p in out_dir.iterdir())
        return 0

    with patch("app.engines.proc_utils.run_cmd_stream", runner), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        result = task.run()

    assert result.status == "completed"
    assert sorted(seen_during_mux) == ["book.m4b.part", "chapters_one.m4a"]
    assert sorted(p.name for p in out_dir.iterdir()) == ["book.m4b", "chapters_one.m4a"]


@pytest.mark.parametrize(
    "line",
    [
        "/Users/u/My Books/p 1/chapters/one two.wav: Invalid data found when processing input",
        "C:\\Users\\Bob Smith\\My Books\\one.wav: Invalid data found when processing input",
        "/Users/steven/Library/Application Support/Studio/projects/p1/chapters/one.wav: Invalid data found when processing input",
    ],
)
def test_failure_reason_drops_every_folder_and_user_name(line):
    from app.orchestration.tasks.assembly import _last_error_line

    reason = _last_error_line([line])

    assert reason == "Invalid data found when processing input"


def test_failure_reason_is_empty_when_the_error_text_is_a_path():
    from app.orchestration.tasks.assembly import _last_error_line

    assert _last_error_line(["Error opening input file /Users/u/My Books/one two.wav"]) == ""


def test_cancel_after_the_book_is_renamed_into_place_still_completes(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    import os

    task, out_dir = _assembly_task(tmp_path)
    real_replace = os.replace

    def replace_then_cancel(src, dst):
        real_replace(src, dst)
        if str(dst).endswith(".m4b"):
            task.on_cancel()

    with patch("app.engines.proc_utils.run_cmd_stream", _mux_failing_runner(0, "")), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0), \
         patch("app.engines.audiobook_utils.os.replace", replace_then_cancel):
        result = task.run()

    assert result.status == "completed"
    assert (out_dir / "book.m4b").exists()


def test_waiting_run_without_a_status_sink_finishes_and_frees_the_lock(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    import app.orchestration.tasks.assembly as assembly_module

    real_lock = assembly_module._project_lock(tmp_path / "m4b")
    task, _ = _assembly_task(tmp_path)
    blocked = threading.Event()

    class _FirstAcquireTimesOut:
        """The first acquire reports a timeout at once, so the wait path runs without sleeping."""

        def __init__(self):
            self.calls = 0

        def acquire(self, timeout=-1):
            self.calls += 1
            if self.calls == 1:
                blocked.set()
                return False
            return real_lock.acquire(timeout=timeout)

        def release(self):
            real_lock.release()

    wrapper = _FirstAcquireTimesOut()
    results = []
    with patch.object(assembly_module, "_project_lock", lambda folder: wrapper), \
         patch("app.engines.proc_utils.run_cmd_stream", _mux_failing_runner(1)), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        runner = threading.Thread(target=lambda: results.append(task.run()), daemon=True)
        runner.start()
        runner.join(timeout=30)

    assert results[0].status == "failed"
    assert blocked.is_set()
    assert real_lock.acquire(blocking=False), "the project lock was left held"
    real_lock.release()


def test_corrupt_cover_fails_assembly_without_leaving_a_book(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    cover = tmp_path / "cover.jpg"
    cover.write_bytes(b"not an image")
    task, out_dir = _assembly_task(tmp_path, cover=cover)

    def runner(cmd, on_output, cancel_check, env=None):
        Path(cmd[-1]).write_bytes(b"partial bytes")
        return 1 if str(cover) in cmd else 0  # ffmpeg rejects the corrupt cover at the mux step

    with patch("app.engines.proc_utils.run_cmd_stream", runner), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        result = task.run()

    assert result.status == "failed"
    assert not list(out_dir.glob("*.m4b")) and not list(out_dir.glob("*.part"))


def test_dispatch_gives_the_task_the_log_relay(clean_db, monkeypatch, production_handlers):
    pid = _project_with_chapters("Relay", ["One"])
    progress = MagicMock()
    progress.reconcile.return_value = {"decision": "queue", "artifact_state": "missing"}
    orchestrator = TaskOrchestrator(progress_service=progress, voice_bridge=MagicMock())
    monkeypatch.setattr("app.api.routers.projects_assembly.create_orchestrator", lambda: orchestrator)
    seen = {}

    def fake_run(self):
        seen["sink"] = getattr(self, "_output_sink", None)
        seen["status_sink"] = getattr(self, "_status_sink", None)
        return TaskResult(status="completed")

    with patch.object(AssemblyTask, "run", fake_run), \
         patch("app.orchestration.scheduler.orchestrator.reserve_task_resources", return_value={"admitted": True}), \
         patch("app.orchestration.scheduler.orchestrator.release_task_resources"):
        response = client.post(f"/api/projects/{pid}/assemble")
        assert orchestrator.wait_for_task(response.json()["job_id"], timeout=30)

    assert callable(seen["sink"])
    assert callable(seen["status_sink"])


class _ObservedLock:
    """Wraps the project lock so a blocked acquire is observable without timing."""

    def __init__(self, inner, on_blocked):
        self._inner = inner
        self._on_blocked = on_blocked

    def acquire(self, timeout=-1):
        if self._inner.acquire(blocking=False):
            return True
        self._on_blocked()
        return self._inner.acquire(timeout=timeout)

    def release(self):
        self._inner.release()


def test_cancelling_one_assembly_does_not_break_another_in_the_same_project(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    import app.orchestration.tasks.assembly as assembly_module

    chapter = tmp_path / "chapters" / "one.wav"
    chapter.parent.mkdir(parents=True)
    chapter.write_bytes(b"RIFF")
    out_dir = tmp_path / "m4b"
    out_dir.mkdir()

    def task(name):
        return AssemblyTask(
            task_id=name, output_path=out_dir / f"{name}.m4b", book_title=name,
            chapters=[{"filename": str(chapter), "title": "One"}],
        )

    first, second = task("first"), task("second")
    FakeEncoderControl.started = threading.Event()
    second_progressed = threading.Event()
    release_mux = threading.Event()
    real_lock = assembly_module._project_lock
    encodes = []

    class _InstantProcess:
        """A finished ffmpeg: writes its output file and exits 0."""

        returncode = 0
        pid = None

        def __init__(self, argv, **kwargs):
            Path(argv[-1]).write_bytes(b"encoded")

            class _Stdout:
                def read(self, _n):
                    return b""

            self.stdout = _Stdout()

        def poll(self):
            return 0

        def wait(self, timeout=None):
            return 0

    class _GatedMux(_InstantProcess):
        """The mux only finishes once the test lets it."""

        def __init__(self, argv, **kwargs):
            second_progressed.set()
            release_mux.wait()
            super().__init__(argv, **kwargs)

    def popen(argv, **kwargs):
        if "-f" in argv and "concat" in argv:
            return _GatedMux(argv, **kwargs)
        encodes.append(argv)
        if len(encodes) == 1:
            return _FakeEncoder(argv, **kwargs)
        return _InstantProcess(argv, **kwargs)

    results = {}
    with patch("studio_plugin_sdk.proc.subprocess.Popen", popen), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0), \
         patch("app.engines.audiobook_utils._probe_sample_rate", return_value=None), \
         patch.object(assembly_module, "_project_lock", lambda folder: _ObservedLock(real_lock(folder), second_progressed.set)):
        t1 = threading.Thread(target=lambda: results.update(first=first.run()), daemon=True)
        t1.start()
        assert FakeEncoderControl.started.wait(timeout=10)
        t2 = threading.Thread(target=lambda: results.update(second=second.run()), daemon=True)
        t2.start()
        # Ends as soon as the second run is either blocked on the project lock
        # (fixed code) or has reached its mux (no lock); never on a timeout.
        assert second_progressed.wait(timeout=30)
        first.on_cancel()
        t1.join(timeout=10)
        release_mux.set()
        t2.join(timeout=30)

    assert results["first"].status == "cancelled"
    assert results["second"].status == "completed"
    assert (out_dir / "second.m4b").exists()
    assert not (out_dir / "first.m4b").exists()


def test_run_clears_the_waiting_frame_once_it_has_the_lock(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    import app.orchestration.tasks.assembly as assembly_module

    holder_lock = assembly_module._project_lock(tmp_path / "m4b")
    task, _ = _assembly_task(tmp_path)
    announced = threading.Event()
    frames: list[tuple[str, str]] = []

    def status_sink(message, reason_code):
        frames.append((message, reason_code))
        announced.set()

    task._status_sink = status_sink
    results = []
    assert holder_lock.acquire(blocking=False)
    with patch("app.engines.proc_utils.run_cmd_stream", _mux_failing_runner(1)), \
         patch("app.engines.audio_ops.get_audio_duration", return_value=3.0):
        runner = threading.Thread(target=lambda: results.append(task.run()), daemon=True)
        runner.start()
        assert announced.wait(timeout=30)
        holder_lock.release()
        runner.join(timeout=30)

    assert [reason for _message, reason in frames] == ["waiting_for_prior_task", "assembly_started"]
    assert "Waiting" not in frames[-1][0]


def test_run_waiting_on_another_assembly_says_so(isolated_storage):
    tmp_path = isolated_storage.projects_dir
    import app.orchestration.tasks.assembly as assembly_module

    holder_lock = assembly_module._project_lock(tmp_path / "m4b")
    task, _ = _assembly_task(tmp_path)
    announced = threading.Event()
    messages: list[str] = []

    def status_sink(message, reason_code):
        messages.append(message)
        announced.set()

    task._status_sink = status_sink
    results = []
    assert holder_lock.acquire(blocking=False)
    try:
        runner = threading.Thread(target=lambda: results.append(task.run()), daemon=True)
        runner.start()
        assert announced.wait(timeout=30)
        task.on_cancel()
        runner.join(timeout=10)
    finally:
        holder_lock.release()

    assert messages == ["Waiting for another assembly of this book to finish."]
    assert results[0].status == "cancelled"


@needs_ffmpeg
def test_mixed_sample_rates_produce_one_correct_book(tmp_path):
    from app.engines.audiobook_utils import assemble_audiobook

    m4b_dir = tmp_path / "m4b"
    m4b_dir.mkdir()
    chapters = []
    for name, rate, channels in (("a", 24000, 1), ("b", 44100, 2), ("c", 48000, 1)):
        wav = tmp_path / "chapters" / f"{name}.wav"
        wav.parent.mkdir(exist_ok=True)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate={rate}:duration=0.2",
             "-ac", str(channels), str(wav)],
            check=True, timeout=30,
        )
        chapters.append({"filename": str(wav), "title": name})
    out = m4b_dir / "book.m4b"

    rc = assemble_audiobook(m4b_dir, "Book", out, lambda _l: None, lambda: False, chapters=chapters)

    assert rc == 0
    info = _probe(out)
    audio = [s for s in info["streams"] if s["codec_type"] == "audio"][0]
    assert abs(float(audio["duration"]) - 0.6) < 0.2
    assert audio["sample_rate"] == "48000"
    decode = subprocess.run(["ffmpeg", "-v", "error", "-i", str(out), "-f", "null", "-"], capture_output=True, text=True, timeout=60)
    assert decode.stderr.strip() == ""


def test_escape_ffmetadata_escapes_every_syntax_character():
    from app.engines.audiobook_utils import _escape_ffmetadata

    assert _escape_ffmetadata("a=b;c#d\\e\nf") == "a\\=b\\;c\\#d\\\\e\\\nf"


def test_unexpected_assembly_exception_never_reaches_the_job_message(isolated_storage, caplog):
    tmp_path = isolated_storage.projects_dir
    import logging
    import re

    task, _ = _assembly_task(tmp_path)
    boom = RuntimeError("ffmpeg exploded at /Users/jane/secret/book.wav")

    with patch("app.engines.audiobook_utils.assemble_audiobook", side_effect=boom), \
         caplog.at_level(logging.ERROR, logger="app.orchestration.failure_message"):
        result = task.run()

    assert result.status == "failed"
    match = re.fullmatch(r"Assembly failed\. \(ref ([0-9a-f]{12})\)", result.message)
    assert match, result.message
    for leaked in ("/", "jane", "RuntimeError", "exploded"):
        assert leaked not in result.message
    records = [r for r in caplog.records if r.name == "app.orchestration.failure_message"]
    assert len(records) == 1
    logged = records[0].getMessage()
    assert f"correlation_id={match.group(1)}" in logged
    assert "ffmpeg exploded at /Users/jane/secret/book.wav" in logged
