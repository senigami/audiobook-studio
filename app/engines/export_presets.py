"""Named export presets for book assembly, and the MP3 outputs they add.

A preset says what file an assembly writes: the M4B audiobook Studio has
always made, one MP3 for the whole book, or one MP3 per chapter in a zip.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Callable

logger = logging.getLogger(__name__)

EXPORT_PRESETS_VERSION = 1

DEFAULT_EXPORT_PRESET = "m4b"
EXPORT_FORMATS = ("m4b", "mp3", "mp3_chapters")
FORMAT_EXTENSIONS = {"m4b": ".m4b", "mp3": ".mp3", "mp3_chapters": ".zip"}
# Every file type an assembly can leave in a book's output folder.
AUDIOBOOK_OUTPUT_EXTENSIONS = tuple(FORMAT_EXTENSIONS.values())
# Unfinished work lives in folders with this prefix, removed when the run ends.
ASSEMBLY_TEMP_PREFIX = ".assembly_tmp_"

BITRATE_RANGE_KBPS = (32, 320)
SAMPLE_RATES = (22050, 24000, 44100, 48000)

BUILT_IN_PRESETS: dict[str, dict[str, Any]] = {
    "m4b": {
        "label": "M4B audiobook",
        "detail": "One file with chapter markers",
        "format": "m4b", "bitrate_kbps": None, "sample_rate": None, "channels": 1,
    },
    "acx": {
        "label": "ACX",
        "detail": "One MP3 per chapter, 192 kbps, 44.1 kHz, mono, in a zip",
        "format": "mp3_chapters", "bitrate_kbps": 192, "sample_rate": 44100, "channels": 1,
    },
    "podcast": {
        "label": "Podcast",
        "detail": "One MP3, 128 kbps, 44.1 kHz, mono",
        "format": "mp3", "bitrate_kbps": 128, "sample_rate": 44100, "channels": 1,
    },
}
CUSTOM_PRESET = "custom"
DEFAULT_CUSTOM = {"format": "mp3", "bitrate_kbps": 128, "sample_rate": 44100, "channels": 1}


def list_export_presets() -> list[dict[str, Any]]:
    presets = [{"id": pid, **spec} for pid, spec in BUILT_IN_PRESETS.items()]
    presets.append({"id": CUSTOM_PRESET, "label": "Custom", "detail": "Choose the format and quality", **DEFAULT_CUSTOM})
    return presets


def validate_custom_preset(custom: Any) -> dict[str, Any]:
    """Return the custom preset's options, or raise ValueError naming the bad one."""
    if custom is None:
        return dict(DEFAULT_CUSTOM)
    if not isinstance(custom, dict):
        raise ValueError("custom must be an object")
    merged = {**DEFAULT_CUSTOM, **{k: custom[k] for k in DEFAULT_CUSTOM if k in custom}}
    if merged["format"] not in EXPORT_FORMATS:
        raise ValueError("custom.format must be one of " + ", ".join(EXPORT_FORMATS))
    bitrate = merged["bitrate_kbps"]
    if isinstance(bitrate, bool) or not isinstance(bitrate, int) or not BITRATE_RANGE_KBPS[0] <= bitrate <= BITRATE_RANGE_KBPS[1]:
        raise ValueError(f"custom.bitrate_kbps must be a whole number from {BITRATE_RANGE_KBPS[0]} to {BITRATE_RANGE_KBPS[1]}")
    if merged["sample_rate"] not in SAMPLE_RATES:
        raise ValueError("custom.sample_rate must be one of " + ", ".join(str(r) for r in SAMPLE_RATES))
    if merged["channels"] not in (1, 2):
        raise ValueError("custom.channels must be 1 or 2")
    return merged


def resolve_export_preset(preset_id: str | None, custom: Any = None) -> dict[str, Any]:
    """The options an assembly runs with for a preset id."""
    pid = preset_id or DEFAULT_EXPORT_PRESET
    if pid == CUSTOM_PRESET:
        return {"id": CUSTOM_PRESET, **validate_custom_preset(custom)}
    spec = BUILT_IN_PRESETS.get(pid)
    if spec is None:
        raise ValueError(f"Unknown export preset: {pid}")
    return {"id": pid, **{k: spec[k] for k in ("format", "bitrate_kbps", "sample_rate", "channels")}}


def output_extension(preset: dict[str, Any] | None) -> str:
    return FORMAT_EXTENSIONS[(preset or {}).get("format") or "m4b"]


def remove_assembly_temp_dirs(folder: Path) -> None:
    """Remove the working folders an assembly that died with the app left behind."""
    from app.utils.pathing import secure_join_flat  # noqa: PLC0415

    if not folder.is_dir():
        return
    for name in [p.name for p in folder.iterdir() if p.is_dir() and p.name.startswith(ASSEMBLY_TEMP_PREFIX)]:
        try:
            shutil.rmtree(secure_join_flat(folder, name), ignore_errors=True)
        except ValueError:
            logger.warning("Could not remove %s left by an interrupted assembly", name)


def remove_finished_chapter_caches(folder: Path) -> None:
    """Remove the pre-encoded copies of finished chapters.

    A finished chapter is remade on every run, so its encode is never reused;
    the M4B path names it after the working folder it came from.
    """
    from app.utils.pathing import secure_join_flat  # noqa: PLC0415

    if not folder.is_dir():
        return
    stem = ASSEMBLY_TEMP_PREFIX.strip("._-")
    for name in [p.name for p in folder.glob(f"{stem}*.m4a*")]:
        try:
            secure_join_flat(folder, name).unlink(missing_ok=True)
        except (ValueError, OSError):
            logger.warning("Could not remove %s left by an assembly", name)


def _mp3_name(index: int, title: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9 ._-]+", "", title or "").strip(" .")[:80] or "Chapter"
    return f"{index:03d} {stem}.mp3"


def _encode_mp3(source: Path, dest: Path, preset: dict[str, Any], title: str | None, run, on_output, cancel_check) -> int:
    cmd = [
        "ffmpeg", "-y", "-i", str(source), "-vn", "-map_metadata", "-1",
        "-c:a", "libmp3lame", "-b:a", f"{preset['bitrate_kbps']}k",
        "-ar", str(preset["sample_rate"]), "-ac", str(preset["channels"]),
    ]
    if title:
        cmd += ["-metadata", f"title={title}"]
    cmd += ["-f", "mp3", str(dest)]
    return run(cmd, on_output, cancel_check)


def assemble_mp3_export(
    *,
    chapters: list[dict[str, str]],
    output_path: Path,
    preset: dict[str, Any],
    book_title: str,
    author: str | None,
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
    cover_path: str | None = None,
) -> int:
    """Write the book as one MP3, or as a zip of one MP3 per chapter.

    The file appears under its real name only once it is whole.
    """
    from .audio_ops import _ffmpeg_concat_entry  # noqa: PLC0415
    from .audiobook_utils import PARTIAL_SUFFIX  # noqa: PLC0415
    from .proc_utils import run_cmd_stream  # noqa: PLC0415

    if not chapters:
        on_output("No audio files found to combine.\n")
        return 1
    part_output = output_path.with_name(output_path.name + PARTIAL_SUFFIX)
    workdir = Path(tempfile.mkdtemp(prefix=ASSEMBLY_TEMP_PREFIX, dir=output_path.parent))
    try:
        encoded: list[Path] = []
        for index, chapter in enumerate(chapters, start=1):
            if cancel_check():
                return 1
            source = Path(chapter["filename"])
            if not source.exists():
                on_output(f"Missing input audio file: {source.name}\n")
                return 1
            dest = workdir / _mp3_name(index, chapter.get("title", ""))
            on_output(f"Encoding {dest.name}...\n")
            rc = _encode_mp3(source, dest, preset, chapter.get("title"), run_cmd_stream, on_output, cancel_check)
            if rc != 0 or not dest.exists():
                on_output(f"Failed to encode {dest.name}\n")
                return rc or 1
            encoded.append(dest)

        if cancel_check():
            return 1
        if preset["format"] == "mp3_chapters":
            with zipfile.ZipFile(part_output, "w", zipfile.ZIP_STORED) as archive:
                for path in encoded:
                    if cancel_check():
                        return 1
                    archive.write(path, arcname=path.name)
        else:
            list_file = workdir / "list.txt"
            list_file.write_text("".join(_ffmpeg_concat_entry(p) for p in encoded), encoding="utf-8")
            cmd = ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file), "-c", "copy",
                   "-metadata", f"title={book_title}"]
            if author:
                cmd += ["-metadata", f"artist={author}"]
            cmd += ["-f", "mp3", str(part_output)]
            rc = run_cmd_stream(cmd, on_output, cancel_check)
            if rc != 0:
                return rc
        if cancel_check() or not part_output.exists():
            return 1
        os.replace(part_output, output_path)
        if cover_path and Path(cover_path).exists():
            try:
                shutil.copy2(cover_path, output_path.with_suffix(Path(cover_path).suffix))
            except OSError:
                logger.warning("Failed to copy cover preview for %s", output_path.name, exc_info=True)
        return 0
    finally:
        part_output.unlink(missing_ok=True)
        shutil.rmtree(workdir, ignore_errors=True)
