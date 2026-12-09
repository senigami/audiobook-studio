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
        _tone(chap_dir / "chapter.wav", 440 + 100 * i)
        update_chapter(cid, audio_status="done", audio_file_path="chapter.wav")
    return pid


@needs_ffmpeg
def test_assemble_route_runs_task_and_produces_playable_m4b_with_own_chapter_titles(clean_db, monkeypatch, production_handlers):
    pid = _project_with_chapters("Book A", ["Alpha", "Beta"])
    # A second project whose chapters share the same file names must not bleed in.
    _project_with_chapters("Book B", ["Other One", "Other Two"])

    progress = MagicMock()
    progress.reconcile.return_value = {"decision": "queue", "artifact_state": "missing"}
    orchestrator = TaskOrchestrator(progress_service=progress, voice_bridge=MagicMock())
    monkeypatch.setattr("app.api.routers.projects_assembly.create_orchestrator", lambda: orchestrator)

    with patch("app.orchestration.scheduler.orchestrator.reserve_task_resources", return_value={"admitted": True}), \
         patch("app.orchestration.scheduler.orchestrator.release_task_resources"):
        response = client.post(f"/api/projects/{pid}/assemble")

    assert response.status_code == 200
    m4b_dir = get_project_m4b_dir(pid)
    m4bs = list(m4b_dir.glob("*.m4b"))
    assert len(m4bs) == 1
    assert m4bs[0].suffix == ".m4b" and not m4bs[0].name.endswith(".m4b.m4b")

    info = _probe(m4bs[0])
    audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
    assert [s["codec_name"] for s in audio] == ["aac"]
    assert abs(float(audio[0]["duration"]) - 2.0) < 0.2
    assert [c["tags"]["title"] for c in info["chapters"]] == ["Alpha", "Beta"]
    assert len(list(get_project_m4b_dir(pid).glob("*.m4a"))) == 2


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

    assert response.status_code == 200
    assert run.call_count == 1
    assert run.call_args.args[0].task_id == response.json()["job_id"]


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


def test_cancel_during_encode_stops_encoder_and_leaves_no_files(tmp_path):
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
        is_audiobook=True,
        book_title="Book",
        chapters=[{"filename": str(chapter), "title": "One"}],
        cover_path=cover,
    )
    launched: list[_FakeEncoder] = []

    def popen(argv, **kwargs):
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


def test_on_cancel_before_run_removes_output_and_run_reports_cancelled(tmp_path):
    out = tmp_path / "book.m4b"
    out.write_bytes(b"stale")
    task = AssemblyTask(task_id="cancel-2", output_path=out, is_audiobook=True, book_title="Book", chapters=[])

    task.on_cancel()

    assert not out.exists()
    assert task.run().status == "cancelled"
