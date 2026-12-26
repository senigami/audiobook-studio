"""Backend half of the word-boundary snap parity fixture (#433).

``tests/fixtures/snap_parity.json`` is read by this test and by the frontend
twin's ``frontend/tests/unit/pages/ChapterEditor/snapParity.test.ts``, so a
change to either snap implementation that the other does not make fails one
of the two suites.
"""

import json
from pathlib import Path

import pytest

from app.domain.chapters.operations import _snap_offset_to_word_boundary

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "snap_parity.json"
SUPPORTED_FIXTURE_VERSION = 1


def _load():
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    if data.get("fixture_version") != SUPPORTED_FIXTURE_VERSION:
        raise ValueError(f"snap_parity.json fixture_version {data.get('fixture_version')!r} is not {SUPPORTED_FIXTURE_VERSION}")
    return data["cases"]


CASES = _load()


def test_fixture_covers_the_known_divergent_and_astral_codepoints():
    texts = "".join(case["text"] for case in CASES)
    for codepoint in ("\ufeff", "\u0085", "\u001c"):
        assert codepoint in texts
    assert any(ord(ch) > 0xFFFF for ch in texts)


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_backend_snap_matches_fixture(case):
    assert _snap_offset_to_word_boundary(case["text"], case["offset"], case["boundary"]) == case["expected"]
