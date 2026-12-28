from __future__ import annotations
import re
from pathlib import Path
from typing import Any, Iterable, Optional

from ..db.core import get_connection
from ..db.segments import segment_text_hash
from ..engines.voice_engines import resolve_profile_engine
from ..engines.behavior import (
    export_capabilities_for,
    get_text_chunk_limit,
    get_text_split_target,
    get_sanitize_categories,
    has_behavior,
)
from .chapters.performance_schema import (
    PerformanceData,
    RenderingMode,
    RenderingValue,
    SegmentKind,
    decode_performance_data,
    parse_performance_data,
)
from .chapters.rendering import (
    CanonicalSegment,
    RenderingDecision,
    RenderingDefaults,
    resolve_rendering,
)

# The TTS render pipeline produces the plain audiobook. Spoken-ness comes
# from resolve_rendering() for this mode (performance-script-format INV-2),
# never from reading performance_data.kind directly.
AUDIOBOOK_RENDER_MODE = RenderingMode.STANDARD_AUDIOBOOK
_ENGINE_SPOKEN_VALUES = frozenset({RenderingValue.SPOKEN, RenderingValue.SPOKEN_BY_NARRATOR})


def load_chunk_segments(chapter_id: str) -> list[dict]:
    with get_connection() as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT s.text_content,
                   s.character_id,
                   s.id,
                   s.segment_order,
                   s.speaker_profile_name,
                   c.speaker_profile_name AS character_speaker_profile_name,
                   s.audio_status,
                   s.audio_file_path,
                   s.audio_generated_at,
                   s.performance_data,
                   s.ai_suggested,
                   s.locked
            FROM chapter_segments s
            LEFT JOIN characters c ON s.character_id = c.id
            WHERE s.chapter_id = ?
            ORDER BY s.segment_order
            """,
            (chapter_id,),
        )
        return [dict(row) for row in cursor.fetchall()]


def guard_profile_name(segment: dict) -> str | None:
    """The voice the write-back guard checks for a row: its own, else its character's.

    Matches ``write_back_segment_audio_guarded``'s SQL, which reads the same
    value off the live row. The chapter default is left out: the row does
    not store it, so the guard cannot see it change.
    """
    return (
        segment.get("speaker_profile_name")
        or segment.get("character_speaker_profile_name")
        or None
    )


CHAPTER_CHANGED_MESSAGE = "The chapter changed while it was rendering. Render it again to include the changes."


class ChapterChangedDuringRender(RuntimeError):
    """A chapter's lines changed between the start of its render and the stitch.

    The message is fixed and client-safe, so the render reports it as is.
    """

    def __init__(self) -> None:
        super().__init__(CHAPTER_CHANGED_MESSAGE)


def check_stitch_matches_live_rows(chapter_id: str, paths: Iterable[str]) -> list[str]:
    """Confirm the stitch is about to join exactly the chapter's current lines.

    Every spoken row must be done through the guarded write-back and point at
    the file stitched in its place, in manuscript order. A line edited,
    recast, added or removed after the render started fails this, so the old
    audio is never marked current (#522). Returns the ids of the rows the
    audiobook does not speak; they have no audio and the caller marks them
    done. Raises ``ChapterChangedDuringRender`` on any mismatch.
    """
    rows = load_chunk_segments(chapter_id)
    spoken = [row for row in rows if is_engine_spoken(row)]
    stitched = [Path(p).name for p in paths]
    current = [row.get("audio_file_path") for row in spoken]
    if any(row.get("audio_status") != "done" for row in spoken) or stitched != current:
        raise ChapterChangedDuringRender()
    spoken_ids = {row["id"] for row in spoken}
    return [row["id"] for row in rows if row["id"] not in spoken_ids]


def resolve_segment_profile_name(segment: dict, default_profile: str | None) -> str | None:
    return (
        segment.get("speaker_profile_name")
        or segment.get("character_speaker_profile_name")
        or default_profile
    )


def audiobook_rendering(segment: dict) -> tuple[RenderingDecision, PerformanceData | None]:
    """Resolve how a segment row renders in the audiobook, plus its parsed annotation.

    A row with no (or unreadable) performance_data resolves as narration, so
    unannotated chapters render exactly as before.
    """
    performance = parse_performance_data(segment.get("performance_data"))
    canonical = CanonicalSegment(
        kind=performance.kind if performance is not None else SegmentKind.NARRATION,
        text=segment.get("text_content") or "",
        performance_data=performance,
        ai_suggested=bool(segment.get("ai_suggested")),
        locked=bool(segment.get("locked")),
    )
    return resolve_rendering(canonical, AUDIOBOOK_RENDER_MODE, RenderingDefaults()), performance


# A line with nothing to say (only punctuation, "…", a bullet) is never sent to
# an engine: it renders as a silent pause of the length XTTS gives a paragraph
# break (PARAGRAPH_PAUSE_MS in tts_xtts/plugin/core/xtts_inference.py).
SILENT_PAUSE_MS = 650
_SILENT_FALLBACK_FORMAT = (1, 2, 24000)  # channels, sample width bytes, rate: what XTTS writes


def has_speakable_text(text: str | None) -> bool:
    """Whether text holds anything an engine can say: a letter or a digit in any script.

    Decides "send to the engine" versus "write silence" for a render group.
    """
    return any(ch.isalnum() for ch in (text or ""))


def group_has_speakable_text(group: dict) -> bool:
    return has_speakable_text(" ".join(group.get("text_parts") or []))


def _sibling_wav_format(segments_dir: Path, own: Path) -> tuple[int, int, int]:
    """Channels, sample width and rate of an already rendered segment: a first
    guess at the chapter's format. The stitch rewrites the silence to the
    chapter's stitch format anyway (``conform_silent_segments``)."""
    import wave  # noqa: PLC0415

    for candidate in sorted(segments_dir.glob("*.wav")):
        if candidate == own:
            continue
        try:
            with wave.open(str(candidate), "rb") as wav:
                if wav.getnframes() > 0:
                    return wav.getnchannels(), wav.getsampwidth(), wav.getframerate()
        except (OSError, EOFError, wave.Error):
            continue
    return _SILENT_FALLBACK_FORMAT


def write_silent_wav(path: Path, duration_ms: int = SILENT_PAUSE_MS) -> Path:
    """Write a silent pause in the best-known segment format.

    The stitch conforms it again to the chapter's stitch format, taken from the
    spoken segments (``conform_silent_segments``), so a guess made before any
    engine output existed cannot corrupt the chapter.
    """
    from ..engines.audio_ops import write_zero_wav  # noqa: PLC0415

    channels, width, rate = _sibling_wav_format(path.parent, path)
    return write_zero_wav(path, channels=channels, sample_width=width, rate=rate, duration_ms=duration_ms)


def render_silent_group(group: dict, chapter_dir: Path) -> Path:
    """Render a group with nothing to say as silence, through the normal artifact path.

    Writes ``segments/<leader id>.wav`` and marks every member row done with
    that file, so ``group_needs_render`` validates it like any engine output
    and the stitch includes it in manuscript order. No engine is called.
    """
    from ..db import update_segments_bulk  # noqa: PLC0415 -- domain must not import db at module load
    import time  # noqa: PLC0415

    out = group_wav_path(chapter_dir, group)
    out.parent.mkdir(parents=True, exist_ok=True)
    write_silent_wav(out)
    update_segments_bulk(
        [seg["id"] for seg in group["segments"]],
        audio_status="done",
        audio_file_path=out.name,
        audio_generated_at=time.time(),
    )
    return out


def resolves_spoken(segment: dict) -> bool:
    """Whether the audiobook speaks this row at all, by its annotation alone.

    Shared by the render pipeline and the chapter progress counts so a
    chapter's "rendered of total" only ever counts lines that can render.
    """
    decision, _ = audiobook_rendering(segment)
    return decision.value in _ENGINE_SPOKEN_VALUES


def is_engine_spoken(segment: dict) -> bool:
    """Whether a row's text goes to a TTS engine at all (stage directions never do)."""
    if not (segment.get("text_content") or "").strip():
        return False
    return resolves_spoken(segment)


def engine_performance(performance: PerformanceData | None, engine_id: str) -> dict[str, Any] | None:
    """The slice of a line's performance cue this engine declares it can take.

    Gated by the manifest's export capabilities, never by engine id:
    delivery needs ``supports_prosody``; emotion and the acting note need
    ``supports_emotion_style``. Returns None when nothing applies, which is
    every bundled engine today. Turning this into engine markup is the
    export layer's job; this only carries the resolved decision.
    """
    if performance is None or performance.performance is None:
        return None
    capabilities = export_capabilities_for(engine_id)
    cue = performance.performance
    carried: dict[str, Any] = {}
    if (capabilities["supports_prosody"] or capabilities["supports_break"]) and cue.delivery is not None:
        delivery = cue.delivery.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
        if not capabilities["supports_prosody"]:
            delivery = {k: v for k, v in delivery.items() if k in ("pause_before_ms", "pause_after_ms")}
        if not capabilities["supports_break"]:
            delivery.pop("pause_before_ms", None)
            delivery.pop("pause_after_ms", None)
        if delivery:
            carried["delivery"] = delivery
    if capabilities["supports_emotion_style"]:
        if cue.emotion is not None:
            carried["emotion"] = cue.emotion.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
        if cue.acting_note:
            carried["acting_note"] = cue.acting_note
    if not carried:
        return None
    carried["export_format"] = capabilities["export_format"]
    return carried


def build_chunk_groups(
    segments: list[dict],
    default_profile: str | None,
    *,
    engine_cache: Optional[dict[str | None, str]] = None,
) -> list[dict]:
    groups: list[dict] = []
    engine_cache = engine_cache if engine_cache is not None else {}

    for segment in segments:
        text = (segment.get("text_content") or "").strip()
        if not text or not is_engine_spoken(segment):
            continue

        profile_name = resolve_segment_profile_name(segment, default_profile)
        cache_key = profile_name or None
        if cache_key in engine_cache:
            engine = engine_cache[cache_key]
        else:
            engine = resolve_profile_engine(profile_name, "unknown")
            engine_cache[cache_key] = engine
        text_length = len(text)
        _, performance = audiobook_rendering(segment)
        carried = engine_performance(performance, engine)

        # A cue applies to its whole utterance, so a cued line never shares
        # a chunk with neighbours that would inherit its delivery.
        last_group = groups[-1] if groups else None
        if (
            last_group
            and carried is None
            and last_group.get("performance") is None
            and last_group["character_id"] == segment.get("character_id")
            and last_group["profile_name"] == profile_name
            and last_group["engine"] == engine
            and (last_group["text_length"] + text_length + 1) <= get_text_chunk_limit(engine)
        ):
            last_group["segments"].append(segment)
            last_group["text_length"] += text_length + 1
            last_group["text_parts"].append(text)
            continue

        group = {
            "character_id": segment.get("character_id"),
            "profile_name": profile_name,
            "engine": engine,
            "segments": [segment],
            "text_parts": [text],
            "text_length": text_length,
        }
        if carried is not None:
            group["performance"] = carried
        groups.append(group)

    return groups


def default_voice_profile(
    explicit: Optional[str], chapter_row: dict, project_row: dict, settings: dict
) -> Optional[str]:
    """The voice for lines that have none: explicit pick, chapter, book, global."""
    for candidate in (
        explicit,
        chapter_row.get("speaker_profile_name"),
        project_row.get("speaker_profile_name"),
        settings.get("default_speaker_profile"),
    ):
        name = (candidate or "").strip()
        if name:
            return name
    return None


def segment_row_as_group(
    segment: dict,
    default_profile: str | None,
    *,
    engine_cache: Optional[dict[str | None, str]] = None,
) -> dict:
    """Wrap a single ``chapter_segments`` row as a one-row chunk-group dict.

    Post-#232 Task 005b, a row IS the render unit by construction (grouping
    now happens once, at row-creation time, inside ``sync_chapter_segments``)
    -- this exists only so the many consumers built against the historical
    ``build_chunk_groups`` group-dict shape (``character_id``/``profile_name``/
    ``engine``/``segments``/``text_parts``/``text_length``) don't each need an
    independent rewrite. Never merges rows; callers that need every row of a
    chapter wrapped this way should use ``rows_as_groups``.
    """
    text = (segment.get("text_content") or "").strip()
    profile_name = resolve_segment_profile_name(segment, default_profile)
    engine_cache = engine_cache if engine_cache is not None else {}
    cache_key = profile_name or None
    if cache_key in engine_cache:
        engine = engine_cache[cache_key]
    else:
        engine = resolve_profile_engine(profile_name, "unknown")
        engine_cache[cache_key] = engine
    group = {
        "character_id": segment.get("character_id"),
        "profile_name": profile_name,
        "engine": engine,
        "segments": [segment],
        "text_parts": [text],
        "text_length": len(text),
    }
    _, performance = audiobook_rendering(segment)
    carried = engine_performance(performance, engine)
    if carried is not None:
        group["performance"] = carried
    return group


def rows_as_groups(segments: list[dict], default_profile: str | None) -> list[dict]:
    """Wrap each engine-spoken row of ``segments`` as its own one-row group.

    Rows the audiobook does not speak (stage directions and other non-spoken
    kinds) are dropped here, which keeps them out of every render, stitch and
    timing path that builds on this function.

    Drop-in replacement for ``build_chunk_groups(segments, default_profile)``
    at every call site that must NOT re-derive grouping at read/render time
    (#232 Task 005b) -- a ``chapter_segments`` row is already the render unit,
    so there is no merging left to do, only the per-row engine resolution
    downstream consumers (e.g. ``handle_mixed_job``'s engine dispatch) still
    depend on.
    """
    engine_cache: dict[str | None, str] = {}
    return [
        segment_row_as_group(segment, default_profile, engine_cache=engine_cache)
        for segment in segments
        if is_engine_spoken(segment)
    ]


def group_wav_path(chapter_dir: Path, group: dict) -> Path:
    """Canonical on-disk WAV path for a rendered chunk group.

    The group's leader (first member) segment id names the file --
    ``chapter_dir / "segments" / f"{leader_id}.wav"``. Single source of
    truth shared by ``build_script_entry_for_group`` (the stitcher's
    script-entry builder) and the orchestrator's timing-sidecar generator
    (``_emit_chapter_timing_sidecar``) so the two never drift apart.
    """
    return chapter_dir / "segments" / f"{group['segments'][0]['id']}.wav"


def group_write_back_fingerprints(group: dict) -> dict[str, dict[str, Any]]:
    """Per line of ``group``, what the write-back guard re-checks before marking it done.

    Captured when the render starts; ``write_back_segment_audio_guarded``
    discards a line whose live row no longer matches (#232 Task 003, INV-2).
    """
    return {
        s["id"]: {
            "text_hash": segment_text_hash(s.get("text_content") or ""),
            "character_id": s.get("character_id"),
            "speaker_profile_name": guard_profile_name(s),
            # Decoded, so a row read raw or decoded fingerprints the same and
            # a cue or stage-direction change mid-render is caught at write-back.
            "performance_data": decode_performance_data(s.get("performance_data")),
        }
        for s in group["segments"]
    }


def build_script_entry_for_group(
    group: dict,
    chapter_dir: Path,
    *,
    default_profile: Optional[str] = None,
    safe_mode: bool = True,
) -> dict[str, Any]:
    """Build a single orchestrator ``script`` entry for one chunk group.

    Extracted (W-PAR 008, R2) from ``app.api.routers.generation``'s
    ``_build_script_for_chapter`` per-group loop body so both the live
    chapter-script builder AND the per-child synthetic-task path (W-PAR 008's
    ``ChapterSynthesisTask``/``SegmentSynthesisTask`` reuse of
    ``_dispatch_segment``) share one script-entry shape — no duplicate logic.

    The returned dict is the shape ``_dispatch_segment``
    (``orchestration/scheduler/orchestrator_helpers.py``) reads for weighted
    progress tracking: ``id``, ``ids``, ``save_path`` (absolute), ``weight``,
    ``text``, ``engine``, plus optional ``speaker_wav``/``voice_profile_dir``.

    Args:
        group: A ``build_chunk_groups`` chunk-group dict.
        chapter_dir: The chapter's asset directory (segment WAVs are written
            under ``chapter_dir / "segments"``).
        default_profile: Fallback engine-resolution profile when the group
            itself does not carry a resolved ``engine``.
        safe_mode: Whether to sanitize/split the group's joined text before
            it reaches the engine.

    Returns:
        dict[str, Any]: One orchestrator script entry for this group.
    """
    from ..db.speakers import get_profile_wavs, get_profile_dir  # noqa: PLC0415

    first = group["segments"][0]
    profile_name = group["profile_name"]
    engine_id = group.get("engine") or resolve_profile_engine(profile_name, default_profile)

    # Resolve voice details
    try:
        sw = get_profile_wavs(profile_name) if profile_name else None
        # Standard single-sample resolution for bridge transport
        if sw and "," in sw:
            sw = sw.split(",")[0]
    except Exception:
        sw = None

    vdir = None
    if profile_name:
        try:
            vdir = str(get_profile_dir(profile_name))
        except Exception:
            vdir = None

    processed = " ".join(group["text_parts"]).strip()
    if safe_mode:
        if has_behavior(engine_id, "sanitize_text"):
            from ..utils.text.textops import sanitize_text  # noqa: PLC0415
            processed = sanitize_text(processed, get_sanitize_categories(engine_id))
        from ..utils.text.textops import safe_split_long_sentences  # noqa: PLC0415
        processed = safe_split_long_sentences(processed, target=get_text_split_target(engine_id))

    # V2 segment path: chapters/{chapter_id}/segments/{first_segment_id}.wav
    # The orchestrator uses absolute paths for bridge transport
    seg_out = group_wav_path(chapter_dir, group)

    # Write-back fingerprint guard (#232 Task 003, INV-2): capture, per
    # member segment, the exact (text_hash, character_id,
    # speaker_profile_name, performance_data) the guard will re-check at write-back time.
    # speaker_profile_name is the line's own voice, else its character's
    # (never the chapter default, which the row does not store). The guard
    # reads the same value off the live row. Rows from get_chapter_segments
    # already carry the character's voice in speaker_profile_name; raw rows
    # carry it in character_speaker_profile_name. Both fingerprint the same (#523).
    fingerprints = group_write_back_fingerprints(group)

    script_entry: dict[str, Any] = {
        "text": processed,
        "speaker_wav": sw,
        "id": first["id"],
        "ids": [s["id"] for s in group["segments"]],
        "save_path": str(seg_out.absolute()),
        "weight": max(1, len(processed)),  # Store weight for orchestrator progress tracking
        "engine": engine_id,
        "fingerprints": fingerprints,
    }
    if vdir:
        script_entry["voice_profile_dir"] = vdir
    # Only present for engines whose manifest can take the cue (see
    # engine_performance), so ordinary entries keep their exact shape.
    if group.get("performance"):
        script_entry["performance"] = group["performance"]

    return script_entry


def get_chunk_group_indexes_for_segment_ids(
    chapter_id: str,
    segment_ids: Iterable[str],
    default_profile: Optional[str] = None,
) -> list[int]:
    """1-based ordinal position (among non-blank rows, in row order) of every
    row in ``segment_ids``.

    Post-#232 Task 005b: a row IS a render group by construction, so this
    reads ``chapter_segments`` rows directly instead of recomputing groups
    via ``build_chunk_groups`` -- the numbering is identical to before
    (build_chunk_groups no longer merges distinct rows either), just derived
    without the redundant regroup. ``default_profile`` is accepted for
    backward-compatible call signatures but no longer used.
    """
    target_ids = {segment_id for segment_id in segment_ids if segment_id}
    if not target_ids:
        return []

    indexes: list[int] = []
    ordinal = 0
    for segment in load_chunk_segments(chapter_id):
        if not is_engine_spoken(segment):
            continue
        ordinal += 1
        if segment["id"] in target_ids:
            indexes.append(ordinal)
    return indexes


def format_chunk_group_label(group_indexes: Iterable[int]) -> Optional[str]:
    indexes = sorted({index for index in group_indexes if index > 0})
    if not indexes:
        return None
    if len(indexes) == 1:
        return f"segment #{indexes[0]}"

    first = indexes[0]
    last = indexes[-1]
    if indexes == list(range(first, last + 1)):
        return f"segments #{first}-{last}"

    return "segments " + ", ".join(f"#{index}" for index in indexes)


def build_chapter_queue_title(chapter_title: str, sort_order: Optional[int] = None) -> str:
    title = (chapter_title or "").strip() or "Untitled Chapter"
    if sort_order is None or sort_order <= 0:
        return title

    part_number = sort_order + 1
    if re.search(rf"\b(?:part|chapter)\s*{part_number}\b", title, re.IGNORECASE):
        return title
    return f"{title} • Part {part_number}"


def build_segment_job_title(
    chapter_title: str,
    chapter_id: str,
    segment_ids: Iterable[str],
    default_profile: Optional[str] = None,
) -> str:
    label = format_chunk_group_label(
        get_chunk_group_indexes_for_segment_ids(
            chapter_id=chapter_id,
            segment_ids=segment_ids,
            default_profile=default_profile,
        )
    )
    if not label:
        return chapter_title
    return f"{chapter_title}: {label}"
