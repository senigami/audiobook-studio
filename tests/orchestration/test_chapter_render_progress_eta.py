"""A chapter render's top-level progress and ETA across several batches (#588).

Runs a real TaskOrchestrator, ProgressService and broadcaster over a chapter
with more segments than the render cap, so children run in several batches.
Replaced: the engine (VoiceBridge.synthesize, whose stdout markers go through a
real watchdog), the cap lookup, the stitch, voice profile resolution and the
websocket send (a sink that records each frame as it would go out). Segment task
runs are counted by a wrapper that calls the real run.
"""

from __future__ import annotations

import contextlib
import json
import threading
import time
import wave
from pathlib import Path
from unittest.mock import patch

import pytest

from app.db.chapters import create_chapter
from app.db.models import Job
from app.db.performance import record_render_sample
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segment
from app.db.state import put_job
from app.engines.watchdog import TtsServerWatchdog
from app.tts_server.performance_settings import resolve_engine_settings_model

SEGMENTS = 8
CAP = 2


class _Lines:
    def __init__(self, lines):
        self._lines = list(lines)

    def readline(self):
        return self._lines.pop(0) if self._lines else ""

    def close(self):
        pass


def _write_wav(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(24000)
        wav.writeframes(b"\x01\x00" * 2400)


def _fake_stitch(_chapter_dir, _paths, out_wav, _on_output, _cancel):
    _write_wav(Path(out_wav))
    return 0


@pytest.fixture(autouse=True)
def _reset_semaphores(monkeypatch):
    from app.orchestration.scheduler import resources as _res

    monkeypatch.setenv("ENGINE_CLASS_ADMISSION", "1")
    for sem in list(_res._engine_semaphores.values()):
        sem.reset()
    _res._global_cap_gate.reset()
    yield
    for sem in list(_res._engine_semaphores.values()):
        sem.reset()
    _res._global_cap_gate.reset()


XTTS_SYNTHESIS_SECONDS = 3.0


def _engine_timing() -> dict:
    """What the TTS server returns for an engine that times its own render (XTTS)."""
    finished = time.time()
    started = finished - XTTS_SYNTHESIS_SECONDS
    return {
        "engine_activity_started_at": started,
        "chapter_render_started_at": started,
        "chapter_render_completed_at": finished,
        "segments": [],
        "model_load_seconds": 0.0,
        "synthesis_duration_seconds": XTTS_SYNTHESIS_SECONDS,
        "sum_segment_render_seconds": XTTS_SYNTHESIS_SECONDS,
        "inter_group_overhead_seconds": 0.0,
    }


def _render(
    chapter_engine: str,
    voice_engines: dict[str, str],
    render_cap: int = CAP,
    timed_engines: frozenset[str] = frozenset(),
) -> list[tuple[int, dict]]:
    """Render a SEGMENTS-line chapter; return (lines finished, frame) pairs for the parent job."""
    from app.api import ws
    from app.api.routers.generation_shared import _build_chapter_synthesis_task
    from app.core.config import get_chapter_dir
    from app.db.state import add_job_listener
    from app.db.state_helpers import _JOB_LISTENERS
    from app.orchestration.progress.broadcaster import configure_progress_broadcaster
    from app.orchestration.progress.service import create_progress_service, set_progress_service
    from app.orchestration.scheduler.orchestrator import TaskOrchestrator
    from app.orchestration.scheduler.resources import ResourceClaim

    lock = threading.Lock()
    finished = [0]
    frames: list[tuple[int, dict]] = []

    def sink(payload, _channel="jobs"):
        frame = json.loads(json.dumps(payload, default=str))
        with lock:
            frames.append((finished[0], frame))

    service = create_progress_service()
    set_progress_service(service)
    configure_progress_broadcaster(sink)
    add_job_listener(ws.broadcast_job_updated)

    project_id = create_project("Batches")
    text = " ".join(f"Line number {i} says something here." for i in range(SEGMENTS))
    chapter_id = create_chapter(project_id, "Chapter", text_content=text)
    sync_chapter_segments(chapter_id, text)
    voices = sorted(voice_engines)
    for index, row in enumerate(get_chapter_segments(chapter_id)):
        update_segment(row["id"], speaker_profile_name=voices[index % len(voices)])

    watchdog = TtsServerWatchdog()

    class Bridge:
        def synthesize(self, request):
            task_id = request["task_id"]
            out = Path(request["output_path"])
            segment_id = (request.get("segment_ids") or ["x"])[0]
            _write_wav(out)
            if timed_engines and request.get("engine_id") not in timed_engines:
                # A cloud engine (ElevenLabs) returns its file with no timing
                # and writes no segment markers.
                return {"status": "ok", "output_path": str(out)}
            watchdog._drain_stream(None, "stdout", _Lines([
                f"[START_SYNTHESIS] {task_id}\n",
                f"[START_SEGMENT] {segment_id} {task_id}\n",
                f"[PROGRESS] 50% {task_id}\n",
                f"[PROGRESS] 100% {task_id}\n",
                f"[SEGMENT_SAVED] {out} {task_id}\n",
            ]))
            result = {"status": "ok", "output_path": str(out)}
            if request.get("engine_id") in timed_engines:
                result["timing"] = _engine_timing()
            return result

        def cancel(self, _task_id):
            return None

    def counted_dispatch(original):
        def run(self, *args, **kwargs):
            result = original(self, *args, **kwargs)
            with lock:
                finished[0] += 1
            return result
        return run

    from app.orchestration.tasks import segment_synthesis

    orchestrator = TaskOrchestrator(progress_service=service, voice_bridge=Bridge())
    task_id = "job-batches"
    put_job(Job(id=task_id, project_id=project_id, chapter_id=chapter_id, engine=chapter_engine,
                status="queued", created_at=time.time()))

    # The lines render through this test's engine only when it times some
    # engines; the other tests keep the app's own (mocked) bridge.
    own_bridge = (
        patch("app.api.routers.generation_shared.create_orchestrator", return_value=orchestrator)
        if timed_engines else contextlib.nullcontext()
    )

    def cap(_engine_id):
        return ResourceClaim(gpu=False, vram_mb=0, cpu_heavy=False, exclusive=False, engine_class="cloud", cap=render_cap)

    try:
        with patch("app.orchestration.tasks.synthesis._manifest_resource_claim", side_effect=cap), \
             patch("app.orchestration.tasks.segment_synthesis._manifest_resource_claim", side_effect=cap), \
             patch("app.engines.watchdog.get_watchdog", return_value=watchdog), \
             patch("tts_engines.tts_mixed.handler.stitch_segments", side_effect=_fake_stitch), \
             patch("tts_engines.tts_mixed.handler.get_audio_duration", return_value=1.0), \
             patch("app.api.ws.manager.broadcast", side_effect=sink), \
             patch.object(segment_synthesis.SegmentSynthesisTask, "run",
                          counted_dispatch(segment_synthesis.SegmentSynthesisTask.run)), \
             patch("app.domain.chunk_groups.resolve_profile_engine",
                   side_effect=lambda name, *_a, **_k: voice_engines.get(name, chapter_engine)), \
             own_bridge:
            task = _build_chapter_synthesis_task(
                task_id=task_id, engine_id=chapter_engine, chapter_id=chapter_id, project_id=project_id,
                output_path=str(get_chapter_dir(project_id, chapter_id) / "chapter.wav"),
                active_profile=voices[0], text_content="", voice_ref=None, display_title="Chapter",
                is_bake=False, safe_mode=False, make_mp3=False, synthesis_settings={},
            )
            assert task.max_concurrent_workers == render_cap
            orchestrator.submit_and_wait(task, timeout=10)
    finally:
        configure_progress_broadcaster(None)
        if ws.broadcast_job_updated in _JOB_LISTENERS:
            _JOB_LISTENERS.remove(ws.broadcast_job_updated)

    assert finished[0] == SEGMENTS
    return [
        (done, frame) for done, frame in frames
        if (frame.get("ids") or {}).get("jobId") == task_id
    ]


def _running(frames, topic):
    return [
        (done, frame["payload"]) for done, frame in frames
        if frame.get("topic") == topic and (frame.get("payload") or {}).get("status") == "running"
    ]


def _assert_progress_covers_the_whole_chapter(frames):
    chapter = _running(frames, "chapters.progress")
    assert chapter, "no running chapter frames"
    assert {payload.get("renderGroupCount") for _, payload in chapter} == {SEGMENTS}
    assert max(payload.get("completedRenderGroups") or 0 for _, payload in chapter) == SEGMENTS

    queue = _running(frames, "queue.items")
    assert queue, "no running queue frames"
    for done, payload in queue:
        if done < SEGMENTS:
            assert payload["progress"] < 1.0, (done, payload)
    progress = [payload["progress"] for _, payload in queue]
    assert progress == sorted(progress)
    # Past the first batch, so a bar that only followed it would stop short.
    assert any(CAP / SEGMENTS < value < 1.0 for value in progress)


def test_multi_batch_render_progress_and_eta_cover_every_segment():
    model = resolve_engine_settings_model("xtts")
    for _ in range(3):
        record_render_sample(
            engine="xtts", tts_model=model, chars=400, segment_count=1,
            duration_seconds=20.0, synthesis_duration_seconds=20.0, sample_type="segment",
        )

    frames = _render("xtts", {"Ava": "xtts", "Ben": "xtts"})

    _assert_progress_covers_the_whole_chapter(frames)
    etas = [
        payload["etaSeconds"] for _, payload in _running(frames, "queue.items")
        if payload.get("etaSeconds") is not None
    ]
    assert len(etas) >= SEGMENTS - 1, etas
    # One countdown for the whole chapter: it never climbs back at a batch boundary.
    assert etas == sorted(etas, reverse=True), etas
    assert etas[0] > etas[-1]


def test_mixed_chapter_eta_ignores_a_rate_stored_under_mixed():
    # The row a Mixed verification wrote before the fix: a 30-character
    # self-check timed at the 0.1 s floor, read back as 300 characters a second.
    record_render_sample(
        engine="mixed", chars=30, segment_count=1, duration_seconds=0.1,
        cps=300.0, synthesis_duration_seconds=0.1, sample_type="verification",
    )

    frames = _render("mixed", {"Ava": "xtts", "Ben": "elevenlabs"})

    _assert_progress_covers_the_whole_chapter(frames)
    eta_frames = [
        frame["payload"] for _, frame in frames
        if (frame.get("payload") or {}).get("etaSeconds") not in (None, 0)
    ]
    assert eta_frames == []


def _record_history(engine: str, cps: float) -> None:
    model = resolve_engine_settings_model(engine)
    for _ in range(3):
        record_render_sample(
            engine=engine, tts_model=model, chars=400, segment_count=1,
            duration_seconds=400 / cps, synthesis_duration_seconds=400 / cps, sample_type="segment",
        )


def _line_chars(voice_index: int, voices: int) -> int:
    return sum(
        len(f"Line number {i} says something here.") for i in range(SEGMENTS) if i % voices == voice_index
    )


def test_mixed_multi_batch_chapter_counts_down_from_each_engines_own_history():
    """#597: a mixed chapter's countdown comes from each line's own engine."""
    from app.orchestration.scheduler.eta import calculate_chapter_startup_eta

    _record_history("xtts", 20.0)
    _record_history("elevenlabs", 80.0)

    frames = _render("mixed", {"Ava": "xtts", "Ben": "elevenlabs"})

    _assert_progress_covers_the_whole_chapter(frames)
    expected_start = (
        calculate_chapter_startup_eta(_line_chars(0, 2), 20.0, SEGMENTS // 2, 0.0)
        + calculate_chapter_startup_eta(_line_chars(1, 2), 80.0, SEGMENTS // 2, 0.0)
    )
    dispatch = [
        payload["etaSeconds"] for _, frame in frames
        for payload in [frame.get("payload") or {}]
        if payload.get("status") == "preparing" and payload.get("etaSeconds")
    ]
    assert dispatch and set(dispatch) == {expected_start}, (dispatch, expected_start)
    etas = [
        payload["etaSeconds"] for _, payload in _running(frames, "queue.items")
        if payload.get("etaSeconds") is not None
    ]
    assert len(etas) >= SEGMENTS - 1, etas
    assert etas == sorted(etas, reverse=True), etas
    assert etas[0] > etas[-1]


def test_mixed_chapter_with_an_engine_lacking_history_shows_no_eta():
    """#597: one engine with lines left and no history means no countdown, never a guess."""
    _record_history("xtts", 20.0)

    frames = _render("mixed", {"Ava": "xtts", "Ben": "elevenlabs"})

    _assert_progress_covers_the_whole_chapter(frames)
    eta_frames = [
        frame["payload"] for _, frame in frames
        if (frame.get("payload") or {}).get("etaSeconds") not in (None, 0)
    ]
    assert eta_frames == []


def test_mixed_chapter_countdown_follows_each_lines_own_engine_time():
    """#597: a slow engine's line takes its share of the time off the countdown, not its share of characters.

    One line at a time (cap 1), so lines finish in script order: XTTS (2 chars/s)
    then ElevenLabs (50 chars/s), alternating, every line the same length.
    """
    _record_history("xtts", 2.0)
    _record_history("elevenlabs", 50.0)

    frames = _render("mixed", {"Ava": "xtts", "Ben": "elevenlabs"}, render_cap=1)

    _assert_progress_covers_the_whole_chapter(frames)
    line = _line_chars(0, 2) / (SEGMENTS // 2)
    xtts_seconds, eleven_seconds = line / 2.0, line / 50.0
    whole = (SEGMENTS // 2) * (xtts_seconds + eleven_seconds)
    start = [
        payload["etaSeconds"] for _, payload in _running(frames, "queue.items")
        if payload.get("progress") == 0.0 and payload.get("etaSeconds")
    ][0]
    after_first_line = [
        payload["etaSeconds"] for _, payload in _running(frames, "queue.items")
        if payload.get("progress") == round(1 / SEGMENTS, 2)
    ]
    by_time = int(round(start * (1 - xtts_seconds / whole)))
    by_characters = int(round(start * (1 - 1 / SEGMENTS)))
    assert by_time != by_characters
    assert after_first_line == [by_time], (after_first_line, by_time, by_characters)


def _sample_rows_by_engine() -> dict[str, list[float]]:
    from app.db.core import get_studio_connection

    with get_studio_connection() as conn:
        rows = conn.execute(
            "SELECT engine, synthesis_duration_seconds FROM render_performance_samples"
        ).fetchall()
    found: dict[str, list[float]] = {}
    for row in rows:
        found.setdefault(row["engine"], []).append(row["synthesis_duration_seconds"])
    return found


def test_mixed_chapter_records_one_speed_sample_per_line_under_its_own_engine():
    """#609: every line a Mixed chapter renders records a sample under its own engine.

    XTTS reports its own timing, so its rows keep that timing; ElevenLabs
    reports none, so its rows are timed by the call.
    """
    frames = _render("mixed", {"Ava": "xtts", "Ben": "elevenlabs"}, timed_engines=frozenset({"xtts"}))

    _assert_progress_covers_the_whole_chapter(frames)
    samples = _sample_rows_by_engine()
    assert sorted(samples) == ["elevenlabs", "xtts"]
    assert samples["xtts"] == [XTTS_SYNTHESIS_SECONDS] * (SEGMENTS // 2)
    assert len(samples["elevenlabs"]) == SEGMENTS // 2
    assert all(0 < seconds < XTTS_SYNTHESIS_SECONDS for seconds in samples["elevenlabs"])
