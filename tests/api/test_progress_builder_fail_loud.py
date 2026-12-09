"""Task 005 — fail-loud guard on progress-bearing builder calls.

R1 revert-check: these tests are RED before Task 005 (the guard does not exist yet —
build_chapter_progress_event and build_queue_item_status_event silently echo
confidence instead of raising).  After adding the guard they turn GREEN.

Decision enforced here:
- build_chapter_progress_event(progress=<non-None>, confidence=None) → ValueError
- build_queue_item_status_event(progress=<non-None>, confidence=None) → ValueError
- build_chapter_progress_event(progress=None, confidence=None) → OK (lifecycle frame)
- build_segment_progress_event(progress=<any>, confidence=None) → OK (emits None confidence)
- build_voice_test_progress_event — untouched, no guard
"""

import pytest

from app.api.contracts.events import (
    build_chapter_progress_event,
    build_queue_item_status_event,
    build_segment_progress_event,
)


# ---------------------------------------------------------------------------
# R1 revert-check tests (RED before guard, GREEN after)
# ---------------------------------------------------------------------------

class TestFailLoudGuard:
    """build_chapter_progress_event and build_queue_item_status_event must raise
    ValueError when progress is present and confidence is None.

    R1 revert-check: before Task 005, both builders invoke compute_progress_confidence
    as a fallback (the echo), so passing confidence=None silently returns a value
    instead of raising.  These tests are RED on pre-Task-005 code because they assert
    a ValueError that was not raised.
    """

    def test_chapter_builder_raises_when_progress_present_confidence_none(self):
        """R1 revert-check: build_chapter_progress_event with progress+confidence=None raises ValueError."""
        with pytest.raises(ValueError, match="confidence=None"):
            build_chapter_progress_event(
                chapter_id="ch-1",
                status="running",
                progress=0.5,
                confidence=None,
            )

    def test_queue_builder_raises_when_progress_present_confidence_none(self):
        """R1 revert-check: build_queue_item_status_event with progress+confidence=None raises ValueError."""
        with pytest.raises(ValueError, match="confidence=None"):
            build_queue_item_status_event(
                job_id="j-1",
                status="running",
                progress=0.5,
                confidence=None,
            )

    def test_chapter_builder_raises_at_zero_progress_confidence_none(self):
        """Guard fires even at progress=0.0 (0.0 is not None → guard applies)."""
        with pytest.raises(ValueError, match="confidence=None"):
            build_chapter_progress_event(
                chapter_id="ch-zero",
                status="running",
                progress=0.0,
                confidence=None,
            )

    def test_queue_builder_raises_at_zero_progress_confidence_none(self):
        """Guard fires even at progress=0.0 for queue builder."""
        with pytest.raises(ValueError, match="confidence=None"):
            build_queue_item_status_event(
                job_id="j-zero",
                status="running",
                progress=0.0,
                confidence=None,
            )


# ---------------------------------------------------------------------------
# Exemption tests (must NOT raise — always pass)
# ---------------------------------------------------------------------------

class TestGuardExemptions:
    """Status-only frames with no progress must NOT raise, regardless of confidence."""

    def test_segment_builder_progress_present_confidence_none_does_not_raise(self):
        """build_segment_progress_event with progress+confidence=None must NOT raise.

        Protects the Option-B direct broadcaster broadcast_segment_progress (ws.py)
        which passes no confidence= argument.
        """
        event = build_segment_progress_event(
            segment_id="seg-1",
            status="running",
            progress=0.5,
            confidence=None,
        )
        # No raise; confidence in payload is None
        assert event["payload"]["confidence"] is None

    def test_chapter_builder_with_confidence_float_does_not_raise(self):
        """When confidence is supplied as a float, no raise regardless of progress."""
        event = build_chapter_progress_event(
            chapter_id="ch-ok",
            status="running",
            progress=0.5,
            confidence=0.7,
        )
        assert event["payload"]["confidence"] == pytest.approx(0.7)

    def test_queue_builder_with_confidence_float_does_not_raise(self):
        """Queue builder with explicit confidence=float builds fine."""
        event = build_queue_item_status_event(
            job_id="j-ok",
            status="running",
            progress=0.5,
            confidence=0.8,
        )
        assert event["payload"]["confidence"] == pytest.approx(0.8)
