"""A mixed chapter's dispatch ETA comes from each line's own engine (#597).

Mixed (a delegation-only engine) renders nothing itself and records no speed,
so its chapter ETA is the sum, per engine with lines left, of that engine's
own calibrated estimate. One engine with lines left and no history means no
ETA at all. A single-engine chapter's ETA must stay exactly what it was: the
last test runs a frozen copy of the pre-#597 function on the same inputs.

Boundaries replaced (R2): the calibration and cold-load lookups (history is a
DB read the integration test in test_chapter_render_progress_eta.py covers)
and ``_publish``. The DB done-row lookup is real.
"""
from __future__ import annotations

import logging
import uuid
from unittest.mock import MagicMock, patch

import pytest

from app.core.boot import run_schema_migrations
from app.db import get_connection
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.orchestration.scheduler.eta import calculate_chapter_startup_eta
from app.orchestration.scheduler.orchestrator_helpers import OrchestratorHelpersMixin
from app.orchestration.tasks.base import StudioTask, TaskContext, TaskResult


class _Orchestrator(OrchestratorHelpersMixin):
    def __init__(self) -> None:
        self.voice_bridge = MagicMock()
        self.progress_service = MagicMock()
        self.published: list[dict] = []

    def _publish(self, **kwargs) -> None:
        self.published.append(kwargs)


def _insert_segment(conn, seg_id, chapter_id, order, start, text, status):
    conn.execute(
        """
        INSERT INTO chapter_segments
            (id, chapter_id, segment_order, text_content, text_hash,
             start_offset, end_offset, character_id, speaker_profile_name,
             audio_status, audio_file_path, audio_generated_at)
        VALUES (?, ?, ?, ?, 'deadbeef', ?, ?, NULL, 'narrator', ?, NULL, NULL)
        """,
        (seg_id, chapter_id, order, text, start, start + len(text), status),
    )
    conn.commit()


def _chapter(rows: list[tuple[str, str, str, str]]) -> tuple[str, list[tuple[str, str, str, str]]]:
    """rows: (segment id, engine, text, audio_status). Returns the chapter id and
    the rows with ids made unique to it (the test DB is shared across tests)."""
    token = uuid.uuid4().hex[:8]
    rows = [(f"{token}-{seg_id}", engine, text, status) for seg_id, engine, text, status in rows]
    run_schema_migrations()
    with get_connection() as conn:
        project_id = create_project("P-597", "/tmp")
        chapter_id = create_chapter(project_id, "C-597")
        start = 0
        for order, (seg_id, _engine, text, status) in enumerate(rows):
            _insert_segment(conn, seg_id, chapter_id, order, start, text, status)
            start += len(text)
    return chapter_id, rows


def _task(engine_id: str, chapter_id: str, rows: list[tuple[str, str, str, str]]):
    groups = [
        {"engine": engine, "segments": [{"id": seg_id}], "text_length": len(text)}
        for seg_id, engine, text, _status in rows
    ]

    class _ChapterTask(StudioTask):
        def __init__(self) -> None:
            self.engine_id = engine_id
            self._dispatch_eta_seconds = None
            self._dispatch_eta_seconds_per_char = None

        def get_expected_duration(self, text, engine_id):
            return 30.0

        def describe(self):
            return TaskContext(
                task_id="job-597", task_type="synthesis", chapter_id=chapter_id,
                payload={"engine_id": engine_id},
            )

        def _build_groups(self):
            return [dict(group) for group in groups]

        def run(self) -> TaskResult:
            return TaskResult(status="completed")

    return _ChapterTask()


def _dispatch(task, calibration: dict, cold: dict | None = None) -> _Orchestrator:
    cold = cold or {}
    orc = _Orchestrator()
    with patch.object(orc, "_resolve_engine_calibration",
                      side_effect=lambda engine: calibration.get(engine, (None, 0.0, None))), \
         patch.object(orc, "_expected_cold_load_seconds",
                      side_effect=lambda engine, _model: cold.get(engine)):
        orc._publish_chapter_dispatch_eta(task=task, context=task.describe())
    return orc


ROWS = [
    ("x1", "xtts", "a" * 200, "unprocessed"),
    ("e1", "elevenlabs", "b" * 300, "unprocessed"),
    ("x2", "xtts", "c" * 100, "unprocessed"),
    ("e2", "elevenlabs", "d" * 100, "unprocessed"),
]
CALIBRATION = {
    "xtts": (10.0, 2.0, "xtts-model"),
    "elevenlabs": (50.0, 1.0, "eleven-model"),
}


def test_mixed_dispatch_eta_sums_each_engines_own_estimate():
    task = _task("mixed", *_chapter(ROWS))

    orc = _dispatch(task, CALIBRATION, cold={"xtts": 12.0})

    expected = (
        calculate_chapter_startup_eta(300, 10.0, 2, 2.0)  # xtts: 300 chars, 2 lines
        + calculate_chapter_startup_eta(400, 50.0, 2, 1.0)  # elevenlabs: 400 chars, 2 lines
        + 12.0  # xtts is cold and has load history
    )
    assert [frame["eta_seconds"] for frame in orc.published] == [int(round(expected))]
    assert orc.published[0]["reason_code"] == "pre_load_eta"
    assert orc.published[0]["status"] == "preparing"
    assert task._dispatch_eta_seconds == int(round(expected))
    # The decay weights a line by its own engine's seconds per character.
    assert task._dispatch_eta_seconds_per_char == {"xtts": 1 / 10.0, "elevenlabs": 1 / 50.0}


def test_mixed_dispatch_eta_counts_only_lines_still_to_render():
    rows = [
        ("x1", "xtts", "a" * 200, "done"),
        ("e1", "elevenlabs", "b" * 300, "unprocessed"),
        ("x2", "xtts", "c" * 100, "unprocessed"),
        ("e2", "elevenlabs", "d" * 100, "done"),
    ]
    task = _task("mixed", *_chapter(rows))

    orc = _dispatch(task, CALIBRATION)

    expected = calculate_chapter_startup_eta(100, 10.0, 1, 2.0) + calculate_chapter_startup_eta(300, 50.0, 1, 1.0)
    assert [frame["eta_seconds"] for frame in orc.published] == [expected]


def test_mixed_dispatch_eta_is_absent_when_an_engine_with_lines_left_has_no_history():
    task = _task("mixed", *_chapter(ROWS))

    orc = _dispatch(task, {"xtts": CALIBRATION["xtts"]})

    assert orc.published == []
    assert task._dispatch_eta_seconds is None
    assert task._dispatch_eta_seconds_per_char is None


def test_mixed_dispatch_eta_ignores_an_engine_whose_lines_are_all_done():
    rows = [
        ("x1", "xtts", "a" * 200, "unprocessed"),
        ("e1", "elevenlabs", "b" * 300, "done"),
    ]
    task = _task("mixed", *_chapter(rows))

    # elevenlabs has no history, but it has nothing left to render.
    orc = _dispatch(task, {"xtts": CALIBRATION["xtts"]})

    assert [frame["eta_seconds"] for frame in orc.published] == [calculate_chapter_startup_eta(200, 10.0, 1, 2.0)]


# ---------------------------------------------------------------------------
# Single-engine chapters: byte-for-byte the pre-#597 estimate.
# ---------------------------------------------------------------------------

def _pre_597_publish_chapter_dispatch_eta(self, *, task, context) -> None:
    """Frozen copy of ``_publish_chapter_dispatch_eta`` at b0e9ee49 (comments dropped)."""
    try:
        payload = context.payload or {}
        engine_id = str(payload.get("engine_id") or getattr(task, "engine_id", "") or "")
        if not engine_id:
            return
        calibrated_cps, calibrated_overhead, tts_model = self._resolve_engine_calibration(engine_id)
        if not calibrated_cps or calibrated_cps <= 0:
            return
        build_groups = getattr(task, "_build_groups", None)
        groups = build_groups() if callable(build_groups) else None
        if not groups:
            return
        total_chars = sum(int((group or {}).get("text_length") or 0) for group in groups)
        if total_chars <= 0:
            return
        chars_remaining = total_chars
        groups_remaining = len(groups)
        if context.chapter_id:
            job_segment_ids: set[str] = set()
            for group in groups:
                for seg in (group or {}).get("segments") or []:
                    sid = seg.get("id")
                    if sid:
                        job_segment_ids.add(sid)
            if job_segment_ids:
                from app.db import get_connection  # noqa: PLC0415
                from app.domain.chapters.summary import get_chapter_summary  # noqa: PLC0415
                with get_connection() as _conn:
                    _summary = get_chapter_summary(_conn, context.chapter_id)
                done_ids = {
                    seg.id for seg in _summary.segments
                    if seg.id in job_segment_ids and seg.audio_status == "done"
                }
                done_chars = sum(
                    seg.char_count for seg in _summary.segments if seg.id in done_ids
                )
                chars_remaining = max(0, total_chars - done_chars)
                groups_remaining = sum(
                    1
                    for group in groups
                    if not all(
                        seg.get("id") in done_ids
                        for seg in ((group or {}).get("segments") or [])
                        if seg.get("id")
                    )
                )
        if chars_remaining <= 0:
            return
        expected_duration = calculate_chapter_startup_eta(
            chars_remaining, calibrated_cps, groups_remaining, calibrated_overhead,
        )
        if expected_duration <= 0:
            return
        load_term = self._expected_cold_load_seconds(engine_id, tts_model) or 0.0
        dispatch_eta_seconds = max(1, int(round(expected_duration + load_term)))
        if hasattr(task, "_dispatch_eta_seconds"):
            task._dispatch_eta_seconds = dispatch_eta_seconds
        self._publish(
            context=context,
            status="preparing",
            eta_seconds=dispatch_eta_seconds,
            reason_code="pre_load_eta",
            message="Preparing synthesis resources…",
        )
    except Exception:
        logging.getLogger(__name__).debug("pre-597 reference failed", exc_info=True)


SINGLE_ENGINE_CASES = [
    # (rows, calibration, cold load)
    (
        [("s1", "xtts", "a" * 200, "unprocessed"), ("s2", "xtts", "b" * 333, "unprocessed")],
        (17.3, 1.7, "xtts-model"), None,
    ),
    (
        [("s1", "xtts", "a" * 200, "done"), ("s2", "xtts", "b" * 333, "unprocessed"),
         ("s3", "xtts", "c" * 41, "unprocessed")],
        (9.1, 4.2, "xtts-model"), 25.5,
    ),
    (
        # A group carrying another engine name than the chapter's still counts
        # as the chapter's own engine, as before.
        [("s1", "xtts", "a" * 90, "unprocessed"), ("s2", "elevenlabs", "b" * 60, "unprocessed")],
        (12.0, 0.0, None), None,
    ),
    (
        [("s1", "xtts", "a" * 200, "done")],  # nothing left: no frame
        (12.0, 0.0, None), None,
    ),
    (
        [("s1", "xtts", "a" * 200, "unprocessed")],  # no history: no frame
        (None, 0.0, None), None,
    ),
]


@pytest.mark.parametrize("rows, calibration, cold", SINGLE_ENGINE_CASES)
def test_single_engine_dispatch_eta_is_unchanged(rows, calibration, cold):
    chapter_id, rows = _chapter(rows)
    context = _task("xtts", chapter_id, rows).describe()
    results = []
    for publish in (OrchestratorHelpersMixin._publish_chapter_dispatch_eta, _pre_597_publish_chapter_dispatch_eta):
        task = _task("xtts", chapter_id, rows)
        orc = _Orchestrator()
        with patch.object(orc, "_resolve_engine_calibration", return_value=calibration), \
             patch.object(orc, "_expected_cold_load_seconds", return_value=cold):
            publish(orc, task=task, context=context)
        results.append((repr(orc.published), task._dispatch_eta_seconds, task._dispatch_eta_seconds_per_char))

    current, reference = results
    assert current == reference


@pytest.mark.parametrize("engine_id", ["xtts", "mixed"])
@pytest.mark.parametrize("needs_render, has_countdown", [(None, True), (lambda _group: True, True), (lambda _group: False, False)])
def test_a_forced_render_of_finished_lines_still_has_a_countdown(engine_id, needs_render, has_countdown):
    """Rows say done on a re-render; what counts is whether the task renders them."""
    chapter_id, rows = _chapter([("a", "xtts", "x" * 200, "done"), ("b", "xtts", "y" * 200, "done")])
    task = _task(engine_id, chapter_id, rows)
    task._needs_render_fn = needs_render

    orc = _dispatch(task, {"xtts": (10.0, 0.0, None)})

    assert bool(orc.published) is has_countdown
