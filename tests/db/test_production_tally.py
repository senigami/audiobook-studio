"""The production tally counts what the person rendered, not engine self-checks."""

from __future__ import annotations

import time

from app.db.performance import get_render_stats, record_render_sample, reset_render_stats


def _sample(words: int, **extra) -> None:
    record_render_sample(
        engine="xtts", chars=words * 5, word_count=words, segment_count=1,
        duration_seconds=2.0, synthesis_duration_seconds=2.0, completed_at=time.time(), **extra,
    )


def test_an_engine_check_is_left_out_of_the_tally():
    reset_render_stats()

    _sample(22, sample_type="verification")
    stats = get_render_stats()
    assert (stats["word_count"], stats["chars"], stats["sample_count"], stats["by_engine"]) == (0, 0, 0, [])

    _sample(40, job_id="job-tally", chapter_id="chapter-tally")
    stats = get_render_stats()
    assert (stats["word_count"], stats["sample_count"]) == (40, 1)
    assert [row["sample_count"] for row in stats["by_engine"]] == [1]
