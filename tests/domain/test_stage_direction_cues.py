"""Stage directions and performance cues in the canonical Performance Script format.

A stage direction is a segment whose ``performance_data.kind`` is
``stage_direction``; a performance cue is ``performance_data.performance`` on
the line it directs (performance-script-format.md). These tests pin the
read/write paths, the render skip (decided through ``resolve_rendering``) and
the capability-gated carry of a cue into the render request.
"""
from __future__ import annotations

import json
import uuid
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.db.chapters import create_chapter
from app.db.core import get_connection
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, update_segment
from app.domain.chapters.operations import (
    SegmentSplitOffsetError,
    get_script_view_payload,
    save_script_assignments,
    split_segment,
)
from app.domain.chapters.performance_schema import PerformanceDataValidationError
from app.domain import chunk_groups
from app.domain.chunk_groups import (
    build_chunk_groups,
    build_script_entry_for_group,
    rows_as_groups,
)

STAGE = {"kind": "stage_direction"}
CUE = {
    "kind": "dialogue",
    "performance": {
        "delivery": {"pace": "slow", "pitch": "low", "pause_before_ms": 400},
        "emotion": {"primary": "grief", "intensity": 0.6},
        "acting_note": "voice catches",
    },
}


def _chapter(texts: list[str], perf: dict[int, str] | None = None) -> tuple[str, str, list[str]]:
    pid = create_project("Stage Cue Test")
    cid = create_chapter(pid, "Chapter 1", text_content=" ".join(texts))
    ids: list[str] = []
    run = uuid.uuid4().hex[:8]
    with get_connection() as conn:
        conn.execute("DELETE FROM chapter_segments WHERE chapter_id = ?", (cid,))
        for order, text in enumerate(texts):
            sid = f"seg_{run}_{order}"
            ids.append(sid)
            conn.execute(
                """
                INSERT INTO chapter_segments
                    (id, chapter_id, segment_order, text_content, character_id,
                     speaker_profile_name, performance_data, audio_status)
                VALUES (?, ?, ?, ?, 'char_a', 'Voice A', ?, 'unprocessed')
                """,
                (sid, cid, order, text, (perf or {}).get(order)),
            )
        conn.commit()
    return pid, cid, ids


def _spans_by_id(cid: str) -> dict[str, dict]:
    return {span["id"]: span for span in get_script_view_payload(cid)["spans"]}


# --- Data model: read and write paths -------------------------------------


def test_unannotated_rows_read_back_without_performance_data():
    _, cid, ids = _chapter(["One.", "Two."])
    spans = _spans_by_id(cid)
    assert spans[ids[0]]["performance_data"] is None
    assert all(seg["performance_data"] is None for seg in get_chapter_segments(cid))


def test_segment_update_validates_and_round_trips_performance_data():
    _, cid, ids = _chapter(["Hello there.", "She walks off."])
    update_segment(ids[1], performance_data=STAGE)
    update_segment(ids[0], performance_data=CUE)

    rows = {row["id"]: row for row in get_chapter_segments(cid)}
    assert rows[ids[1]]["performance_data"] == STAGE
    assert rows[ids[0]]["performance_data"]["performance"]["acting_note"] == "voice catches"
    assert _spans_by_id(cid)[ids[1]]["performance_data"] == STAGE

    with pytest.raises(PerformanceDataValidationError):
        update_segment(ids[0], performance_data={"kind": "not_a_kind"})
    assert {r["id"]: r for r in get_chapter_segments(cid)}[ids[0]]["performance_data"]["kind"] == "dialogue"


def test_script_assignment_writes_keeps_and_clears_performance_data():
    _, cid, ids = _chapter(["Line one.", "Line two."])
    save_script_assignments(cid, assignments=[{"span_ids": [ids[0]], "character_id": None, "performance_data": STAGE}])
    assert _spans_by_id(cid)[ids[0]]["performance_data"] == STAGE

    # A voice paint without the key must not wipe the annotation.
    save_script_assignments(cid, assignments=[{"span_ids": [ids[0]], "character_id": "char_b"}])
    span = _spans_by_id(cid)[ids[0]]
    assert span["character_id"] == "char_b"
    assert span["performance_data"] == STAGE

    save_script_assignments(cid, assignments=[{"span_ids": [ids[0]], "character_id": "char_b", "performance_data": None}])
    assert _spans_by_id(cid)[ids[0]]["performance_data"] is None

    with pytest.raises(PerformanceDataValidationError):
        save_script_assignments(cid, assignments=[{"span_ids": [ids[1]], "performance_data": {"kind": 3}}])


def test_range_assignment_writes_performance_data_on_the_painted_range_only():
    _, cid, ids = _chapter(["He paused. Then he left."])
    save_script_assignments(
        cid,
        assignments=[],
        range_assignments=[{
            "start_span_id": ids[0], "start_offset": 11,
            "end_span_id": ids[0], "end_offset": 24,
            "character_id": None, "performance_data": STAGE,
        }],
    )
    rows = get_chapter_segments(cid)
    assert [r["text_content"] for r in rows] == ["He paused. ", "Then he left."]
    assert rows[0]["performance_data"] is None
    assert rows[1]["performance_data"] == STAGE


# --- Render pipeline --------------------------------------------------------


@pytest.fixture
def engine_xtts():
    with patch("app.domain.chunk_groups.resolve_profile_engine", return_value="xtts"):
        yield


def _rows(cid: str) -> list[dict]:
    return get_chapter_segments(cid)


def test_stage_direction_never_becomes_a_render_group(engine_xtts):
    _, cid, ids = _chapter(["Hello.", "She turns away.", "Goodbye."], perf={1: '{"kind": "stage_direction"}'})
    group_ids = [s["id"] for g in rows_as_groups(_rows(cid), "Voice A") for s in g["segments"]]
    assert group_ids == [ids[0], ids[2]]
    merged = [s["id"] for g in build_chunk_groups(_rows(cid), "Voice A") for s in g["segments"]]
    assert ids[1] not in merged
    # A per-mode override still goes through resolve_rendering: spoken wins.
    update_segment(ids[1], performance_data={"kind": "stage_direction", "rendering": {"standard_audiobook": "spoken"}})
    assert ids[1] in [s["id"] for g in rows_as_groups(_rows(cid), "Voice A") for s in g["segments"]]


def test_chapter_script_path_never_sends_stage_direction(engine_xtts):
    """Whole-chapter bridge path and the parallel per-child path both build
    script entries from rows_as_groups; neither may carry the stage line."""
    from app.api.routers.generation_shared import _build_script_for_chapter

    pid, cid, ids = _chapter(["Hello.", "She turns away.", "Goodbye."], perf={1: '{"kind": "stage_direction"}'})
    script = _build_script_for_chapter(cid, pid, "Voice A")
    sent_ids = [sid for entry in script for sid in entry["ids"]]
    assert ids[1] not in sent_ids
    assert all("turns away" not in entry["text"] for entry in script)


def test_mixed_handler_never_renders_stage_direction(engine_xtts):
    from tts_engines.tts_mixed import handler

    pid, cid, ids = _chapter(["Hello.", "She turns away.", "Goodbye."], perf={1: '{"kind": "stage_direction"}'})
    rendered: list[str] = []

    def fake_render(group, *args, **kwargs):
        rendered.extend(s["id"] for s in group["segments"])
        return handler.RenderGroupResult(status="completed")

    job = SimpleNamespace(
        chapter_id=cid, project_id=pid, chapter_file="c1.txt", speaker_profile="Voice A",
        segment_ids=list(ids), is_bake=False, safe_mode=True,
    )
    with patch.object(handler, "render_one_group", side_effect=fake_render), \
         patch.object(handler, "update_job"), \
         patch.object(handler, "broadcast_segments_updated"):
        handler.handle_mixed_job("job-1", job, 0.0, lambda line: None, lambda: False)
    assert rendered == [ids[0], ids[2]]


def _caps(prosody: bool, emotion: bool):
    def caps(engine_id):
        if engine_id != "fake_ssml":
            return {"export_format": None, "supports_per_span_voice": False, "supports_emotion_style": False,
                    "supports_prosody": False, "supports_break": False}
        return {"export_format": "ssml_w3c", "supports_per_span_voice": False, "supports_emotion_style": emotion,
                "supports_prosody": prosody, "supports_break": False}
    return caps


def test_cue_reaches_render_request_only_for_capable_engine(tmp_path):
    _, cid, ids = _chapter(["Quietly now.", "Next line."], perf={0: json.dumps(CUE)})

    with patch("app.domain.chunk_groups.resolve_profile_engine", return_value="fake_ssml"), \
         patch.object(chunk_groups, "export_capabilities_for", side_effect=_caps(prosody=True, emotion=False)):
        groups = rows_as_groups(_rows(cid), "Voice A")
        entry = build_script_entry_for_group(groups[0], tmp_path, safe_mode=False)
        merged = build_chunk_groups(_rows(cid), "Voice A")
    assert groups[0]["performance"]["delivery"] == {"pace": "slow", "pitch": "low"}
    assert "emotion" not in groups[0]["performance"]
    assert entry["performance"]["export_format"] == "ssml_w3c"
    assert "performance" not in groups[1]
    # The cued line is its own chunk so its delivery never colors the next line.
    assert [len(g["segments"]) for g in merged] == [1, 1]

    # Real bundled manifest (xtts declares no export capability): nothing carried.
    with patch("app.domain.chunk_groups.resolve_profile_engine", return_value="xtts"):
        groups = rows_as_groups(_rows(cid), "Voice A")
        entry = build_script_entry_for_group(groups[0], tmp_path, safe_mode=False)
    assert "performance" not in groups[0]
    assert "performance" not in entry



def test_pause_requires_break_capability():
    _, cid, _ = _chapter(["Quietly now."], perf={0: json.dumps(CUE)})
    with patch("app.domain.chunk_groups.resolve_profile_engine", return_value="fake_ssml"), \
         patch.object(chunk_groups, "export_capabilities_for", side_effect=_caps(prosody=True, emotion=False)):
        group = rows_as_groups(_rows(cid), "Voice A")[0]
    assert "pause_before_ms" not in group["performance"]["delivery"]
    caps = {**_caps(prosody=False, emotion=False)("fake_ssml"), "supports_break": True}
    with patch("app.domain.chunk_groups.resolve_profile_engine", return_value="fake_ssml"), \
         patch.object(chunk_groups, "export_capabilities_for", return_value=caps):
        group = rows_as_groups(_rows(cid), "Voice A")[0]
    assert group["performance"]["delivery"] == {"pause_before_ms": 400}


# --- Split -------------------------------------------------------------------


def test_split_keeps_voice_and_performance_data_and_invalidates_audio():
    _, cid, ids = _chapter(["First half. Second half.", "Tail."], perf={0: json.dumps(CUE)})
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET audio_status = 'done', audio_file_path = 'a.wav' WHERE id = ?", (ids[0],))
        conn.commit()

    result = split_segment(ids[0], 12)
    left, right = result["segments"]
    assert (left["id"], left["text_content"], right["text_content"]) == (ids[0], "First half. ", "Second half.")
    for half in (left, right):
        assert half["character_id"] == "char_a"
        assert half["speaker_profile_name"] == "Voice A"
        assert half["performance_data"]["performance"]["acting_note"] == "voice catches"
        assert half["audio_status"] == "unprocessed"
        assert half["audio_file_path"] is None
    assert [r["id"] for r in get_chapter_segments(cid)] == [ids[0], right["id"], ids[1]]


@pytest.mark.parametrize("offset", [0, 24, -1, 99])
def test_split_rejects_offsets_at_the_ends_or_out_of_range(offset):
    _, cid, ids = _chapter(["First half. Second half."])
    with pytest.raises(SegmentSplitOffsetError):
        split_segment(ids[0], offset)
    assert len(get_chapter_segments(cid)) == 1


def test_split_unknown_segment_returns_none():
    assert split_segment("missing-segment", 3) is None


# --- Chapter progress --------------------------------------------------------


def test_chapter_progress_counts_only_spoken_lines():
    """A chapter whose spoken lines are all rendered reads 100% even with a
    stage direction in it, in every count the UI and handlers read."""
    from app.db.chapters import get_chapter, get_chapter_segments_counts, list_chapters

    pid, cid, ids = _chapter(
        ["Hello.", "She turns away.", "Quietly now.", "Goodbye."],
        perf={1: json.dumps(STAGE), 2: json.dumps(CUE)},
    )
    with get_connection() as conn:
        conn.execute(
            "UPDATE chapter_segments SET audio_status = 'done' WHERE id IN (?, ?, ?)",
            (ids[0], ids[2], ids[3]),
        )
        conn.commit()

    assert get_chapter_segments_counts(cid) == (3, 3)
    chap = get_chapter(cid)
    assert (chap["done_segments_count"], chap["total_segments_count"]) == (3, 3)
    listed = {c["id"]: c for c in list_chapters(pid)}[cid]
    assert (listed["done_segments_count"], listed["total_segments_count"]) == (3, 3)

    # A cued line is spoken, so an unrendered one still holds progress back.
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET audio_status = 'unprocessed' WHERE id = ?", (ids[2],))
        conn.commit()
    assert get_chapter_segments_counts(cid) == (2, 3)


def test_mixed_group_forwards_capability_filtered_performance_to_bridge(tmp_path):
    from tts_engines.tts_mixed import handler

    performance = {"export_format": "ssml_w3c", "delivery": {"pace": "slow"}}
    group = {"segments": [{"id": "s1"}], "profile_name": "Voice A", "engine": "fake", "text_parts": ["Hello"], "performance": performance}
    with patch.object(handler, "update_segment"), patch.object(handler, "get_speaker_settings", return_value={}), \
         patch.object(handler, "extract_engine_settings", return_value={}), \
         patch.object(handler, "get_voice_profile_dir", return_value=tmp_path), \
         patch.object(handler, "generate_via_bridge", return_value=0) as bridge, \
         patch.object(handler, "_is_valid_segment_artifact", return_value=True), \
         patch.object(handler, "update_segments_bulk"):
        handler.render_one_group(group, tmp_path, lambda _: None, lambda: False, "job", False)
    # The script is what travels to the engine; a bare performance key was dropped on the way.
    assert bridge.call_args.kwargs["script"] == [{"text": "Hello", "performance": performance}]


def test_a_failed_line_turned_into_a_stage_direction_no_longer_counts_as_failed():
    from app.db.chapters import get_chapter, list_chapters, list_chapters_needing_attention

    pid, cid, ids = _chapter(
        ["Hello.", "She turns away.", "Quietly now."],
        perf={1: json.dumps(STAGE), 2: json.dumps(CUE)},
    )
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET audio_status = 'failed' WHERE id = ?", (ids[1],))
        conn.commit()

    assert get_chapter(cid)["failed_segments_count"] == 0
    assert {c["id"]: c for c in list_chapters(pid)}[cid]["failed_segments_count"] == 0
    assert cid not in {c["id"] for c in list_chapters_needing_attention()}

    # A spoken line with a cue still counts.
    with get_connection() as conn:
        conn.execute("UPDATE chapter_segments SET audio_status = 'failed' WHERE id = ?", (ids[2],))
        conn.commit()

    assert get_chapter(cid)["failed_segments_count"] == 1
    needing = {c["id"]: c for c in list_chapters_needing_attention()}
    assert needing[cid]["failed_lines"] == 1
