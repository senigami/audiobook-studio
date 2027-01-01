"""Silence trim on the way into an assembly: gaps shorten, the rendered chapter is never changed."""
import hashlib
import shutil
import subprocess
from pathlib import Path

import pytest

from app.core.config import get_project_m4b_dir
from app.db.projects import create_project
from app.engines.audio_finishing import (
    SILENCE_TRIM_CHOICES,
    SILENCE_TRIM_STRENGTHS,
    finish_chapters,
    silence_trim_filter,
)
from app.engines.audio_ops import get_audio_duration
from app.orchestration.tasks.assembly import AssemblyTask

needs_ffmpeg = pytest.mark.skipif(
    not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg/ffprobe not installed"
)


def _speech_with_gap(path: Path, gap_seconds: float = 3.0) -> None:
    """One second of tone, a silent gap, one second of tone."""
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error",
         "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
         "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono:d={gap_seconds}",
         "-f", "lavfi", "-i", "sine=frequency=660:duration=1",
         "-filter_complex", "[0][1][2]concat=n=3:v=0:a=1", str(path)],
        check=True, timeout=30,
    )


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_off_is_a_choice_and_the_strengths_get_stronger():
    assert SILENCE_TRIM_CHOICES == ("off", "light", "medium", "strong")
    gaps = [SILENCE_TRIM_STRENGTHS[s]["max_gap_seconds"] for s in ("light", "medium", "strong")]
    assert gaps == sorted(gaps, reverse=True)
    assert silence_trim_filter("medium") == "silenceremove=stop_periods=-1:stop_duration=0.8:stop_threshold=-45.0dB"


def test_with_trim_off_the_chapters_are_handed_on_untouched(tmp_path):
    source = tmp_path / "chapter.wav"
    source.write_bytes(b"RIFF")
    chapters = [{"filename": str(source), "title": "One"}]
    out = finish_chapters(chapters, tmp_path, on_output=lambda _l: None, cancel_check=lambda: False)
    assert out == chapters
    assert [p.name for p in tmp_path.iterdir()] == ["chapter.wav"]


def test_a_missing_chapter_or_a_cancel_stops_the_run(tmp_path):
    missing = [{"filename": str(tmp_path / "gone.wav"), "title": "One"}]
    assert finish_chapters(missing, tmp_path, silence_trim="light", on_output=lambda _l: None, cancel_check=lambda: False) is None
    (tmp_path / "here.wav").write_bytes(b"RIFF")
    here = [{"filename": str(tmp_path / "here.wav"), "title": "One"}]
    assert finish_chapters(here, tmp_path, silence_trim="light", on_output=lambda _l: None, cancel_check=lambda: True) is None


@needs_ffmpeg
@pytest.mark.parametrize("strength", ["light", "medium", "strong"])
def test_a_long_gap_is_cut_to_the_strengths_length_and_the_source_is_unchanged(tmp_path, strength):
    source = tmp_path / "src" / "chapter.wav"
    _speech_with_gap(source)
    before = _sha(source)
    work = tmp_path / "work"
    work.mkdir()

    out = finish_chapters(
        [{"filename": str(source), "title": "One"}], work,
        silence_trim=strength, on_output=lambda _l: None, cancel_check=lambda: False,
    )

    assert out[0]["title"] == "One" and Path(out[0]["filename"]).parent == work
    expected = 2.0 + SILENCE_TRIM_STRENGTHS[strength]["max_gap_seconds"]
    assert get_audio_duration(Path(out[0]["filename"])) == pytest.approx(expected, abs=0.1)
    assert _sha(source) == before


@needs_ffmpeg
def test_a_gap_shorter_than_the_limit_is_left_alone(tmp_path):
    source = tmp_path / "src" / "chapter.wav"
    _speech_with_gap(source, gap_seconds=0.4)
    out = finish_chapters(
        [{"filename": str(source), "title": "One"}], tmp_path,
        silence_trim="strong", on_output=lambda _l: None, cancel_check=lambda: False,
    )
    assert get_audio_duration(Path(out[0]["filename"])) == pytest.approx(2.4, abs=0.05)


def test_task_keeps_its_trim_strength_through_describe_and_rebuild(tmp_path):
    task = AssemblyTask(task_id="t1", output_path=tmp_path / "b.m4b", book_title="B", silence_trim="strong")
    assert AssemblyTask.from_task_context(task.describe()).silence_trim == "strong"
    assert AssemblyTask(task_id="t2", output_path=tmp_path / "b.m4b", book_title="B").silence_trim == "off"


@needs_ffmpeg
def test_assembly_with_trim_makes_a_shorter_book_and_leaves_only_the_book_behind(clean_db, tmp_path):
    pid = create_project("Trimmed")
    m4b_dir = get_project_m4b_dir(pid)
    source = tmp_path / "chapter.wav"
    _speech_with_gap(source)
    before = _sha(source)
    chapters = [{"filename": str(source), "title": "One"}]

    plain = AssemblyTask(task_id="plain", output_path=m4b_dir / "plain.m4b", project_id=pid, book_title="T", chapters=chapters).run()
    trimmed = AssemblyTask(
        task_id="trim", output_path=m4b_dir / "trim.m4b", project_id=pid, book_title="T", chapters=chapters, silence_trim="strong",
    ).run()

    assert (plain.status, trimmed.status) == ("completed", "completed"), (plain.message, trimmed.message)
    assert get_audio_duration(m4b_dir / "plain.m4b") == pytest.approx(5.0, abs=0.2)
    assert get_audio_duration(m4b_dir / "trim.m4b") == pytest.approx(2.5, abs=0.2)
    assert _sha(source) == before
    # The plain run keeps its reusable encode; the trimmed run leaves no working files.
    leftovers = sorted(p.name for p in m4b_dir.iterdir() if p.suffix != ".m4b")
    assert all("assembly_tmp" not in name for name in leftovers), leftovers
    assert [p for p in m4b_dir.iterdir() if p.is_dir()] == []
