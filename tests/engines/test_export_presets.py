"""Export presets: what each one resolves to, and the MP3 outputs written with real ffmpeg."""
import json
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest

from app.engines.export_presets import (
    ASSEMBLY_TEMP_PREFIX,
    assemble_mp3_export,
    list_export_presets,
    output_extension,
    remove_assembly_temp_dirs,
    resolve_export_preset,
)
from app.orchestration.tasks.assembly import AssemblyTask

needs_ffmpeg = pytest.mark.skipif(
    not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg/ffprobe not installed"
)


def _tone(path: Path, freq: int, seconds: float = 1.0) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=frequency={freq}:duration={seconds}", str(path)],
        check=True, timeout=30,
    )


def _stream(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
        check=True, capture_output=True, text=True, timeout=30,
    )
    return json.loads(out.stdout)


def test_the_four_presets_are_offered_in_order():
    assert [p["id"] for p in list_export_presets()] == ["m4b", "acx", "podcast", "custom"]


def test_no_preset_means_the_m4b_audiobook():
    assert resolve_export_preset(None)["format"] == "m4b"
    assert output_extension(None) == ".m4b"


def test_acx_is_one_192k_mono_mp3_per_chapter():
    preset = resolve_export_preset("acx")
    assert (preset["format"], preset["bitrate_kbps"], preset["sample_rate"], preset["channels"]) == ("mp3_chapters", 192, 44100, 1)
    assert output_extension(preset) == ".zip"


def test_unknown_preset_is_refused():
    with pytest.raises(ValueError, match="Unknown export preset"):
        resolve_export_preset("flac")


@pytest.mark.parametrize("bad", [
    {"format": "ogg"}, {"bitrate_kbps": 8}, {"bitrate_kbps": 999}, {"bitrate_kbps": "128"},
    {"bitrate_kbps": True}, {"sample_rate": 8000}, {"channels": 6}, "mp3",
])
def test_custom_options_out_of_range_are_refused(bad):
    with pytest.raises(ValueError):
        resolve_export_preset("custom", bad)


def test_custom_fills_missing_options_from_its_defaults():
    preset = resolve_export_preset("custom", {"format": "m4b", "bitrate_kbps": 96})
    assert preset == {"id": "custom", "format": "m4b", "bitrate_kbps": 96, "sample_rate": 44100, "channels": 1}


def test_task_keeps_its_preset_through_describe_and_rebuild(tmp_path):
    preset = resolve_export_preset("podcast")
    task = AssemblyTask(task_id="t1", output_path=tmp_path / "b.mp3", book_title="B", export_preset=preset)
    rebuilt = AssemblyTask.from_task_context(task.describe())
    assert rebuilt.export_preset == preset


def test_leftover_working_folders_are_removed(tmp_path):
    left = tmp_path / f"{ASSEMBLY_TEMP_PREFIX}abc"
    left.mkdir()
    (left / "x.mp3").write_bytes(b"x")
    keep = tmp_path / "keep"
    keep.mkdir()
    remove_assembly_temp_dirs(tmp_path)
    assert not left.exists() and keep.exists()


@needs_ffmpeg
def test_podcast_preset_writes_one_mp3_of_both_chapters(tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    _tone(src / "a.wav", 440)
    _tone(src / "b.wav", 660)
    output = out_dir / "book.mp3"
    rc = assemble_mp3_export(
        chapters=[{"filename": str(src / "a.wav"), "title": "One"}, {"filename": str(src / "b.wav"), "title": "Two"}],
        output_path=output, preset=resolve_export_preset("podcast"), book_title="Book", author="Ann",
        on_output=lambda _l: None, cancel_check=lambda: False,
    )
    assert rc == 0
    probe = _stream(output)
    stream = probe["streams"][0]
    assert (stream["codec_name"], stream["sample_rate"], stream["channels"]) == ("mp3", "44100", 1)
    assert 1.8 < float(probe["format"]["duration"]) < 2.3
    assert [p.name for p in out_dir.iterdir()] == ["book.mp3"]


@needs_ffmpeg
def test_acx_preset_writes_a_zip_with_one_mp3_per_chapter(tmp_path):
    _tone(tmp_path / "a.wav", 440)
    _tone(tmp_path / "b.wav", 660)
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    output = out_dir / "book.zip"
    rc = assemble_mp3_export(
        chapters=[{"filename": str(tmp_path / "a.wav"), "title": "One: the start"}, {"filename": str(tmp_path / "b.wav"), "title": "Two"}],
        output_path=output, preset=resolve_export_preset("acx"), book_title="Book", author=None,
        on_output=lambda _l: None, cancel_check=lambda: False,
    )
    assert rc == 0
    with zipfile.ZipFile(output) as archive:
        assert archive.namelist() == ["001 One the start.mp3", "002 Two.mp3"]
        archive.extract("001 One the start.mp3", tmp_path / "x")
    stream = _stream(tmp_path / "x" / "001 One the start.mp3")["streams"][0]
    assert (stream["codec_name"], stream["sample_rate"], stream["channels"], stream["bit_rate"]) == ("mp3", "44100", 1, "192000")
    assert [p.name for p in out_dir.iterdir()] == ["book.zip"]


@needs_ffmpeg
def test_a_cancelled_export_leaves_nothing_behind(tmp_path):
    _tone(tmp_path / "a.wav", 440)
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    rc = assemble_mp3_export(
        chapters=[{"filename": str(tmp_path / "a.wav"), "title": "One"}],
        output_path=out_dir / "book.mp3", preset=resolve_export_preset("podcast"), book_title="Book", author=None,
        on_output=lambda _l: None, cancel_check=lambda: True,
    )
    assert rc != 0
    assert list(out_dir.iterdir()) == []
