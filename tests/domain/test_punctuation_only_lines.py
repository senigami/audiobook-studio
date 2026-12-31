"""Lines with nothing to say (only punctuation) are a silent pause, never an engine call."""
from __future__ import annotations

import wave

import pytest

from app.domain.chunk_groups import (
    SILENT_PAUSE_MS,
    build_chunk_groups,
    group_has_speakable_text,
    has_speakable_text,
    render_silent_group,
)

PUNCT_LINES = ["\u2026\r\n\r\n", "\u2022\t\r\n\r\n"]


@pytest.mark.parametrize("text", PUNCT_LINES + ["...", "-- ?!", " \u2014 "])
def test_punctuation_only_text_has_nothing_to_say(text):
    assert not has_speakable_text(text)


@pytest.mark.parametrize("text", ["Hello.", "\u65e5\u672c\u8a9e\u306e\u6587", "42", "\u2026and then"])
def test_text_with_a_letter_or_digit_is_speakable(text):
    assert has_speakable_text(text)


def test_group_speakable_check_reads_the_group_text():
    groups = build_chunk_groups(
        [{"id": "a", "text_content": "\u2026", "character_id": "c1"}], default_profile="V",
    )
    assert len(groups) == 1 and not group_has_speakable_text(groups[0])


def _group(seg_id: str, text: str) -> dict:
    return {"segments": [{"id": seg_id, "audio_status": "unprocessed"}], "text_parts": [text]}


def test_silent_group_is_a_650ms_wav_marked_done(tmp_path):
    from app.db.chapters import create_chapter
    from app.db.core import get_connection
    from app.db.projects import create_project
    from app.db.segments import get_chapter_segments

    cid = create_chapter(create_project("Silent"), "C", text_content="\u2026")
    sid = get_chapter_segments(cid)[0]["id"]
    out = render_silent_group(_group(sid, "\u2026"), tmp_path)

    with wave.open(str(out), "rb") as wav:
        assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (1, 2, 24000)
        assert wav.getnframes() / wav.getframerate() == pytest.approx(SILENT_PAUSE_MS / 1000)
        assert set(wav.readframes(wav.getnframes())) == {0}
    with get_connection() as conn:
        row = conn.execute("SELECT audio_status, audio_file_path FROM chapter_segments WHERE id = ?", (sid,)).fetchone()
    assert (row["audio_status"], row["audio_file_path"]) == ("done", f"{sid}.wav")


def test_silence_matches_the_format_of_an_already_rendered_segment(tmp_path):
    from app.domain.chunk_groups import write_silent_wav

    seg_dir = tmp_path / "segments"
    seg_dir.mkdir()
    with wave.open(str(seg_dir / "real.wav"), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(44100)
        wav.writeframes(b"\x01\x00" * 2 * 100)
    out = write_silent_wav(seg_dir / "x.wav")
    with wave.open(str(out), "rb") as wav:
        assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (2, 2, 44100)


def test_sequential_mixed_path_writes_silence_and_never_calls_the_engine(tmp_path, monkeypatch):
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import get_chapter_segments
    from tts_engines.tts_mixed import handler

    cid = create_chapter(create_project("Seq Silent"), "C", text_content="\u2026")
    sid = get_chapter_segments(cid)[0]["id"]

    def engine_edge(*_a, **_k):
        raise AssertionError("a line with nothing to say must not reach the engine")

    monkeypatch.setattr(handler, "_render_segment", engine_edge)
    saved: list[str] = []
    group = {**_group(sid, "\u2026"), "profile_name": "V", "engine": "xtts"}
    result = handler.render_one_group(group, tmp_path, saved.append, lambda: False, "t1", True, chapter_id=cid)

    assert result.status == "completed"
    with wave.open(str(result.output_path), "rb") as wav:
        assert wav.getnframes() / wav.getframerate() == pytest.approx(0.65)
    assert saved and "[SEGMENT_SAVED]" in saved[0]
