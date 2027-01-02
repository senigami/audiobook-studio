"""XTTS can add words after a short line; such a take is said again (#790)."""

import pytest

from tts_engines.tts_xtts.plugin.core import xtts_inference as inference

RATE = inference.SAMPLE_RATE
LINE = "Curiouser and curiouser!"


@pytest.fixture(autouse=True)
def _fresh_voices():
    inference._slow_voice_lines.clear()
    yield
    inference._slow_voice_lines.clear()


def _say(seconds: list[float], text: str = LINE, speed: float = 1.0, voice: str = "v"):
    """Speak *text* with takes of the given lengths; returns (kept seconds, takes used)."""
    left = list(seconds)
    kept = inference._without_made_up_speech(lambda: [0.0] * round(left.pop(0) * RATE), text, speed, voice)
    return len(kept) / RATE, len(seconds) - len(left)


def test_a_normal_take_is_kept_at_once():
    assert _say([2.5, 1.0, 1.0]) == (2.5, 1)


def test_a_take_with_made_up_speech_is_said_again():
    assert _say([7.4, 2.4, 1.0]) == (2.4, 2)


def test_a_cut_off_retake_never_replaces_the_whole_line():
    assert _say([7.4, 0.2, 2.4]) == (2.4, 3)


def test_the_shortest_take_wins_when_all_run_long():
    assert _say([9.0, 6.0, 8.0]) == (6.0, 3)


def test_long_text_and_slow_speech_are_left_alone():
    assert _say([60.0, 1.0], text="word " * 40) == (60.0, 1)
    assert _say([6.0, 1.0], speed=0.5) == (6.0, 1)


def test_a_line_of_numbers_has_time_to_be_read_out():
    assert _say([5.0, 1.0], text="Call 555 0142.") == (5.0, 1)


def test_a_slow_voice_is_not_repeated_forever():
    _say([9.0, 9.0, 9.0], voice="slow")
    _say([9.0, 9.0, 9.0], voice="slow")
    assert _say([9.0, 1.0, 1.0], voice="slow") == (9.0, 1)
    assert _say([9.0, 2.0], voice="other") == (2.0, 2)


def test_a_slow_voice_gets_its_retries_back_after_a_normal_take():
    _say([9.0, 9.0, 9.0], voice="slow")
    _say([9.0, 9.0, 9.0], voice="slow")
    assert _say([2.5], voice="slow") == (2.5, 1)
    assert _say([7.4, 2.4, 1.0], voice="slow") == (2.4, 2)


def test_a_voice_that_keeps_making_words_up_still_gets_its_retries():
    for _ in range(3):
        assert _say([7.9, 5.1, 7.6]) == (5.1, 3)
