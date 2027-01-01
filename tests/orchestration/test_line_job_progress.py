"""A job for chosen lines reports how much of the job is done (#762).

It has no script, so its progress used to be the current line's own percent:
0% for most of the job, then 100% with lines still to render.

Boundary replaced: the engine (a marker stream) and ``_publish``. Rows are real.
"""

from __future__ import annotations

import uuid
from unittest.mock import MagicMock, patch

from app.core.boot import run_schema_migrations
from app.db import get_connection
from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.engines.watchdog import TtsServerWatchdog
from app.orchestration.progress.service import ProgressService
from app.orchestration.scheduler.orchestrator_helpers import OrchestratorHelpersMixin
from app.orchestration.tasks.base import StudioTask, TaskContext, TaskResult


class _Stream:
    def __init__(self, lines):
        self._lines = lines

    def readline(self):
        return self._lines.pop(0) if self._lines else ""

    def close(self):
        pass


class _Orchestrator(OrchestratorHelpersMixin):
    def __init__(self):
        self.voice_bridge = MagicMock()
        self.progress_service = MagicMock()
        self.published = []

    def _publish(self, **kwargs):
        self.published.append(kwargs)


def _lines(*lengths: int, texts: dict[int, str] | None = None) -> tuple[str, list[str]]:
    run_schema_migrations()
    token = uuid.uuid4().hex[:8]
    chapter_id = create_chapter(create_project("P-762", "/tmp"), "C-762")
    ids = [f"{token}-{i}" for i in range(len(lengths))]
    with get_connection() as conn:
        for order, (line_id, length) in enumerate(zip(ids, lengths)):
            conn.execute(
                "INSERT INTO chapter_segments (id, chapter_id, segment_order, text_content, text_hash,"
                " start_offset, end_offset, speaker_profile_name, audio_status)"
                " VALUES (?, ?, ?, ?, 'x', ?, ?, 'narrator', 'done')",
                (line_id, chapter_id, order, (texts or {}).get(order, "a" * length), order * 1000, order * 1000 + length),
            )
        conn.commit()
    return chapter_id, ids


def _progress_of_a_job(chapter_id: str, chosen: list[str], silent: tuple[str, ...] = ()) -> list[float]:
    stream = []
    for line_id in chosen:
        if line_id in silent:
            # What the handler sends for a line with nothing to say: the saved file only.
            stream += [f"[SEGMENT_SAVED] /tmp/{line_id}.wav\n"]
            continue
        stream += [f"[START_SEGMENT] {line_id}\n", "[PROGRESS] 50%\n", "[PROGRESS] 100%\n",
                   f"[SEGMENT_SAVED] /tmp/{line_id}.wav\n"]

    class _LineJob(StudioTask):
        prefers_local_execution = True

        def get_expected_duration(self, text, engine_id):
            return None

        def describe(self):
            return TaskContext(task_id="job-762", task_type="synthesis", chapter_id=chapter_id,
                               payload={"engine_id": "mixed", "script_text": "", "segment_ids": chosen})

        def run(self):
            watchdog._drain_stream(None, "stdout", _Stream(stream))
            return TaskResult(status="completed")

    watchdog, orchestrator, task = TtsServerWatchdog(), _Orchestrator(), _LineJob()
    with patch("app.engines.watchdog.get_watchdog", return_value=watchdog), \
         patch("app.jobs.registry.JobHandlerRegistry.get_handler", return_value=None):
        orchestrator._dispatch(task=task, context=task.describe())
    seen = [e["progress"] for e in orchestrator.published if e.get("status") == "running" and e.get("progress") is not None]
    return [p for i, p in enumerate(seen) if i == 0 or p != seen[i - 1]]


def test_progress_counts_the_jobs_own_lines_by_length():
    chapter_id, ids = _lines(500, 20, 20, 60)

    # The long first line is not in the job, and the rows' old "done" is not progress.
    assert _progress_of_a_job(chapter_id, ids[1:]) == [0.0, 0.1, 0.2, 0.3, 0.4, 0.7, 0.99]


def test_a_line_with_nothing_to_say_counts_as_done_when_its_silence_is_saved():
    chapter_id, ids = _lines(20, 5, 75, texts={1: "\u2026 \u2026 \u2026"})

    assert _progress_of_a_job(chapter_id, ids, silent=(ids[1],)) == [0.0, 0.1, 0.2, 0.25, 0.625, 0.99]


def test_a_job_whose_lines_are_unknown_never_shows_one_lines_percent():
    chapter_id, _ids = _lines(20)

    assert _progress_of_a_job(chapter_id, ["gone-1", "gone-2"]) == [0.0]


def _topics(**extra) -> list[str]:
    sent = []
    service = ProgressService(
        reconcile_fn=MagicMock(), eta_fn=MagicMock(return_value=None),
        broadcaster=lambda payload, channel: sent.append(payload["topic"]),
    )
    service.publish(job_id="job-762b", status="running", scope="segment", chapter_id="c", progress=0.4, **extra)
    return sent


def test_the_jobs_own_progress_reaches_the_chapter_bar():
    assert "chapters.progress" in _topics(total_render_weight=100)
    assert "chapters.progress" not in _topics()
