"""Audiobook assembly and manifest utilities."""

from __future__ import annotations

import logging
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Callable

from app.core.config import AUDIOBOOK_BITRATE

logger = logging.getLogger(__name__)

PARTIAL_SUFFIX = ".part"


def assemble_audiobook(
    input_folder: Path,
    book_title: str,
    output_m4b: Path,
    on_output: Callable[[str], None],
    cancel_check: Callable[[], bool],
    chapter_titles: dict[str, str] | None = None,
    author: str | None = None,
    narrator: str | None = None,
    chapters: list[dict[str, str]] | None = None,  # List of {filename, title}
    cover_path: str | None = None,
    bitrate_kbps: int | None = None,
) -> int:
    """Combine audio segments into a single M4B audiobook with chapters.

    ``bitrate_kbps`` overrides the default AAC bitrate; its pre-encoded
    chapters are cached under their own names, so the two never mix.
    """
    from .audio_ops import _ffmpeg_concat_entry, get_audio_duration
    from .proc_utils import run_cmd_stream

    # 1. Gather files
    if chapters:
        # Use provided list from interaction
        files = [c["filename"] for c in chapters]
        final_titles = {c["filename"]: c["title"] for c in chapters}
    else:
        all_files = [f for f in os.listdir(input_folder) if f.endswith((".wav", ".mp3")) and not f.startswith("seg_")]
        # Group by stem, prioritizing wav
        chapters_found: dict[str, str] = {}
        for f in all_files:
            stem = Path(f).stem
            ext = Path(f).suffix.lower()
            if stem not in chapters_found:
                chapters_found[stem] = f
            else:
                current_ext = Path(chapters_found[stem]).suffix.lower()
                if ext == ".wav" and current_ext != ".wav":
                    chapters_found[stem] = f

        def extract_number(filename: str) -> int:
            match = re.search(r"(?:part_)?(\d+)(?:\.|$|_)", filename, re.IGNORECASE)
            return int(match.group(1)) if match else 0

        sorted_stems = sorted(chapters_found.keys(), key=extract_number)
        files = [chapters_found[s] for s in sorted_stems]
        final_titles = {}

    if not files:
        on_output("No audio files found to combine.\n")
        return 1

    # 2. Build Metadata and Concat List
    metadata_file = _create_temp_manifest(f"{output_m4b.stem}_", ".metadata.txt")
    list_file = _create_temp_manifest(f"{output_m4b.stem}_", ".list.txt")

    metadata = ";FFMETADATA1\n"
    metadata += f"title={_escape_ffmetadata(book_title)}\n"
    if author:
        metadata += f"artist={_escape_ffmetadata(author)}\n"
    if narrator:
        metadata += f"comment={_escape_ffmetadata(narrator)}\n"
    metadata += "\n"

    current_offset = 0.0
    # The concat demuxer copies the first file's sample rate, so every chapter
    # must share one rate or the rest play at the wrong speed.
    source_rates = [_probe_sample_rate(input_folder / f) for f in files]
    known_rates = [r for r in source_rates if r]
    target_rate = max(known_rates) if known_rates else None
    mixed_rates = len(set(known_rates)) > 1
    part_output = output_m4b.with_name(output_m4b.name + PARTIAL_SUFFIX)
    bitrate = f"{bitrate_kbps}k" if bitrate_kbps else str(AUDIOBOOK_BITRATE)
    cache_tag = f".b{bitrate_kbps}" if bitrate_kbps else ""

    try:
        with open(list_file, "w") as lf:
            for f in files:
                if cancel_check():
                    return 1
                file_path = input_folder / f
                if not file_path.exists():
                    on_output(f"Missing input audio file: {file_path}\n")
                    return 1

                m4a_path = _cached_m4a_path(input_folder, file_path, cache_tag)
                needs_encode = not _cache_is_complete(m4a_path, file_path, get_audio_duration, target_rate)

                if needs_encode:
                    on_output(f"Pre-encoding {f} to AAC...\n")
                    # Encode under a temporary name so an interrupted or failed
                    # encode can never be mistaken for a finished cache file.
                    part_path = m4a_path.with_name(m4a_path.name + PARTIAL_SUFFIX)
                    encode_cmd = [
                        "ffmpeg",
                        "-y",
                        "-i",
                        str(file_path),
                        "-c:a",
                        "aac",
                        "-b:a",
                        bitrate,
                        "-ac",
                        "1",
                        "-vn",
                    ]
                    if mixed_rates:
                        encode_cmd += ["-ar", str(target_rate)]
                    encode_cmd += ["-f", "ipod", str(part_path)]
                    try:
                        encode_rc = run_cmd_stream(encode_cmd, on_output, cancel_check)
                        if encode_rc == 0 and part_path.exists():
                            os.replace(part_path, m4a_path)
                    finally:
                        part_path.unlink(missing_ok=True)
                    if encode_rc != 0:
                        m4a_path.unlink(missing_ok=True)
                        on_output(f"Failed to encode {f}\n")
                        return encode_rc

                duration = get_audio_duration(m4a_path)

                lf.write(_ffmpeg_concat_entry(m4a_path))

                start_ms = int(current_offset * 1000)
                end_ms = int((current_offset + duration) * 1000)

                # Use custom title if provided, else use stem
                stem = Path(f).stem
                if f in final_titles:
                    display_name = final_titles[f]
                elif chapter_titles:
                    display_name = chapter_titles.get(stem + ".txt") or chapter_titles.get(stem) or stem
                else:
                    display_name = stem

                metadata += "[CHAPTER]\nTIMEBASE=1/1000\n"
                metadata += f"START={start_ms}\n"
                metadata += f"END={end_ms}\n"
                metadata += f"title={_escape_ffmetadata(display_name)}\n\n"

                current_offset += duration

        metadata_file.write_text(metadata, encoding="utf-8")

        # 3. Run FFmpeg
        on_output(f"Assembling audiobook: {book_title}\n")
        on_output(f"Combining {len(files)} files into {output_m4b.name}...\n")

        cmd = [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-i",
            str(metadata_file),
        ]
        if cover_path:
            on_output(f"Checking cover path: {cover_path}\n")
        if cover_path and Path(cover_path).exists():
            on_output(f"Cover image found, adding to ffmpeg: {cover_path}\n")
            cmd.extend(["-i", str(cover_path)])

        cmd.extend(["-map", "0:a"])
        if cover_path and Path(cover_path).exists():
            cmd.extend(["-map", "2:v", "-c:v", "copy", "-disposition:v:0", "attached_pic"])
        cmd.extend(["-map_metadata", "1", "-c:a", "copy", "-movflags", "+faststart", "-f", "ipod", str(part_output)])

        if cancel_check():
            return 1
        # The book appears under its real name only once ffmpeg has exited
        # cleanly; a stopped or failed mux leaves nothing a library could list.
        rc = run_cmd_stream(cmd, on_output, cancel_check)
        if rc == 0:
            try:
                os.replace(part_output, output_m4b)
            except FileNotFoundError:
                logger.warning("ffmpeg exited cleanly but wrote no output at %s", part_output)

        # 4. Copy cover art if successful so frontend can show it in the library
        if rc == 0 and cover_path and Path(cover_path).exists():
            try:
                import shutil
                cover_ext = Path(cover_path).suffix
                cover_dest = output_m4b.with_suffix(cover_ext)
                shutil.copy2(cover_path, cover_dest)
                on_output(f"Saved cover preview to: {cover_dest.name}\n")
            except Exception:
                logger.warning("Failed to copy cover preview to %s", output_m4b.with_suffix(Path(cover_path).suffix), exc_info=True)
                on_output("Warning: Failed to copy cover preview.\n")

        return rc
    finally:
        # run_cmd_stream has already reaped ffmpeg by the time we get here, so
        # nothing is still writing these files.
        part_output.unlink(missing_ok=True)
        if list_file.exists():
            list_file.unlink()
        if metadata_file.exists():
            metadata_file.unlink()


def _escape_ffmetadata(value: str) -> str:
    """Escape a value for an ffmetadata file (ffmpeg treats = ; # \\ and newline as syntax)."""
    value = value.replace("\r\n", "\n").replace("\r", " ")
    for ch in ("\\", "=", ";", "#", "\n"):
        value = value.replace(ch, "\\" + ch)
    return value


def _probe_sample_rate(path: Path) -> int | None:
    """Sample rate of the first audio stream, or None when it cannot be read."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate",
             "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
            capture_output=True, text=True, timeout=30, check=False,
        )
        return int(out.stdout.strip()) if out.returncode == 0 and out.stdout.strip() else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _cache_is_complete(
    m4a_path: Path,
    source_path: Path,
    get_duration: Callable[[Path], float],
    target_rate: int | None = None,
) -> bool:
    """A cache file is reusable only if it is newer than its source, as long as it and at the book's sample rate."""
    try:
        if not m4a_path.exists() or m4a_path.stat().st_mtime < source_path.stat().st_mtime:
            return False
    except OSError:
        logger.debug("Could not compare timestamps for cached audiobook segment %s", m4a_path, exc_info=True)
        return False
    source_len = get_duration(source_path)
    cache_len = get_duration(m4a_path)
    if cache_len <= 0 or source_len <= 0:
        return False
    if target_rate:
        cache_rate = _probe_sample_rate(m4a_path)
        if cache_rate is not None and cache_rate != target_rate:
            return False
    return abs(source_len - cache_len) <= max(0.25, 0.01 * source_len)


def _create_temp_manifest(prefix: str, suffix: str) -> Path:
    """Create a temporary file for manifest generation."""
    import re
    safe_prefix = re.sub(r"[^A-Za-z0-9._-]+", "_", prefix) or "audiobook"
    fd, tmp = tempfile.mkstemp(prefix=safe_prefix, suffix=suffix)
    os.close(fd)
    return Path(tmp)


def _cached_m4a_path(input_folder: Path, source_path: Path, tag: str = "") -> Path:
    """Return the AAC cache path for an assembly input."""
    try:
        if source_path.parent.resolve() == input_folder.resolve():
            return input_folder / f"{source_path.stem}{tag}.m4a"
    except OSError:
        if source_path.parent == input_folder:
            return input_folder / f"{source_path.stem}{tag}.m4a"

    parent = re.sub(r"[^A-Za-z0-9._-]+", "_", source_path.parent.name).strip("._-")
    prefix = f"{parent}_" if parent else ""
    return input_folder / f"{prefix}{source_path.stem}{tag}.m4a"
