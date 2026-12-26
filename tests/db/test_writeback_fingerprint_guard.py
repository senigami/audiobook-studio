"""Tests for the write-back fingerprint guard (#232 Task 003).

Exercises `write_back_segment_audio_guarded` against a real schema built by
`app.db.core.init_db()` + the version-1 migration, so the guard's SQL runs
against the actual `chapter_segments`/`segment_audio_tombstones` shape
(INV-2, INV-3).
"""
import time
import uuid

import pytest

from app.db.core import get_connection, init_db
from app.db.migrations.registry import MIGRATIONS
from app.db.migrations.runner import run_migrations
from app.db.segments import (
    segment_text_hash,
    write_back_segment_audio_guarded,
)


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test_writeback_guard.db"
    monkeypatch.setenv("DB_PATH", str(path))
    init_db()
    with get_connection() as conn:
        run_migrations(conn, MIGRATIONS)
    return path


def _seed_segment(conn, *, text="Hello world.", character_id=None, speaker_profile_name=None):
    project_id = str(uuid.uuid4())
    chapter_id = str(uuid.uuid4())
    segment_id = str(uuid.uuid4())
    conn.execute("INSERT INTO projects (id, name) VALUES (?, ?)", (project_id, "P"))
    conn.execute(
        "INSERT INTO chapters (id, project_id, title) VALUES (?, ?, ?)",
        (chapter_id, project_id, "C"),
    )
    conn.execute(
        """
        INSERT INTO chapter_segments
            (id, chapter_id, segment_order, text_content, text_hash,
             character_id, speaker_profile_name, audio_status)
        VALUES (?, ?, 0, ?, ?, ?, ?, 'unprocessed')
        """,
        (segment_id, chapter_id, text, segment_text_hash(text), character_id, speaker_profile_name),
    )
    conn.commit()
    return chapter_id, segment_id


def _fetch_segment(conn, segment_id):
    row = conn.execute(
        "SELECT audio_status, audio_file_path, audio_generated_at, text_hash, "
        "character_id, speaker_profile_name FROM chapter_segments WHERE id = ?",
        (segment_id,),
    ).fetchone()
    return dict(row)


def test_stale_text_hash_is_discarded_not_applied(db_path):
    """R1: today's blind write-back applies a render whose text changed
    underneath it (a resync happened mid-render). The guard must discard it."""
    with get_connection() as conn:
        chapter_id, segment_id = _seed_segment(conn, text="Original text.")

        # Fingerprint captured AT SUBMISSION TIME (before the mutation).
        stale_fingerprint = {
            segment_id: {
                "text_hash": segment_text_hash("Original text."),
                "character_id": None,
                "speaker_profile_name": None,
            }
        }

        # Simulate a resync mutating the row's text/hash while the render
        # for the OLD text is still in flight.
        conn.execute(
            "UPDATE chapter_segments SET text_content = ?, text_hash = ? WHERE id = ?",
            ("Edited text.", segment_text_hash("Edited text."), segment_id),
        )
        conn.commit()

    result = write_back_segment_audio_guarded(stale_fingerprint, "/tmp/seg.wav", chapter_id)

    assert result == {"applied": [], "stale": [segment_id]}

    with get_connection() as conn:
        row = _fetch_segment(conn, segment_id)
    assert row["audio_status"] == "unprocessed"
    assert row["audio_file_path"] is None

    with get_connection() as conn:
        tombstones = conn.execute(
            "SELECT filename, chapter_id FROM segment_audio_tombstones"
        ).fetchall()
    assert [dict(t) for t in tombstones] == [{"filename": "seg.wav", "chapter_id": chapter_id}]


def test_matching_fingerprint_is_applied(db_path):
    """The positive case: fingerprint still matches, write-back succeeds normally."""
    with get_connection() as conn:
        chapter_id, segment_id = _seed_segment(conn, text="Stable text.")
        fingerprint = {
            segment_id: {
                "text_hash": segment_text_hash("Stable text."),
                "character_id": None,
                "speaker_profile_name": None,
            }
        }

    result = write_back_segment_audio_guarded(fingerprint, "/tmp/stable.wav", chapter_id)

    assert result == {"applied": [segment_id], "stale": []}

    with get_connection() as conn:
        row = _fetch_segment(conn, segment_id)
    assert row["audio_status"] == "done"
    assert row["audio_file_path"] == "stable.wav"
    assert row["audio_generated_at"] is not None

    with get_connection() as conn:
        tombstones = conn.execute("SELECT * FROM segment_audio_tombstones").fetchall()
    assert tombstones == []


def test_mid_render_voice_reassignment_is_caught_as_stale(db_path):
    """A mid-render voice-profile reassignment (segment's own column changes,
    no text change) must be caught by the guard -- otherwise the write-back
    would apply results rendered in the wrong voice."""
    with get_connection() as conn:
        chapter_id, segment_id = _seed_segment(
            conn, text="Some line.", speaker_profile_name="narrator_a"
        )
        fingerprint = {
            segment_id: {
                "text_hash": segment_text_hash("Some line."),
                "character_id": None,
                "speaker_profile_name": "narrator_a",
            }
        }
        # Reassign the SEGMENT's own voice column mid-render (not the
        # character's default -- that case is an accepted, documented gap).
        conn.execute(
            "UPDATE chapter_segments SET speaker_profile_name = ? WHERE id = ?",
            ("narrator_b", segment_id),
        )
        conn.commit()

    result = write_back_segment_audio_guarded(fingerprint, "/tmp/voice.wav", chapter_id)

    assert result == {"applied": [], "stale": [segment_id]}
    with get_connection() as conn:
        row = _fetch_segment(conn, segment_id)
    assert row["audio_status"] == "unprocessed"


def test_successful_writeback_clears_preexisting_tombstone(db_path):
    """A filename that was previously tombstoned (e.g. from a prior
    invalidation) and is now legitimately re-rendered under the same id must
    have its tombstone cleared in the same transaction as the apply."""
    with get_connection() as conn:
        chapter_id, segment_id = _seed_segment(conn, text="Re-rendered.")
        conn.execute(
            "INSERT INTO segment_audio_tombstones (filename, chapter_id, created_at) VALUES (?, ?, ?)",
            (f"{segment_id}.wav", chapter_id, time.time()),
        )
        conn.commit()
        fingerprint = {
            segment_id: {
                "text_hash": segment_text_hash("Re-rendered."),
                "character_id": None,
                "speaker_profile_name": None,
            }
        }

    result = write_back_segment_audio_guarded(
        fingerprint, f"/tmp/{segment_id}.wav", chapter_id
    )

    assert result == {"applied": [segment_id], "stale": []}
    with get_connection() as conn:
        tombstones = conn.execute("SELECT * FROM segment_audio_tombstones").fetchall()
    assert tombstones == []


def test_partial_batch_applies_per_row_not_all_or_nothing(db_path):
    """A batch write-back for a multi-segment group where one member's
    fingerprint is stale and another's still matches must apply the matching
    one and discard only the stale one."""
    with get_connection() as conn:
        chapter_id, fresh_id = _seed_segment(conn, text="Fresh.")
        _, stale_id = _seed_segment(conn, text="Stale original.")
        conn.execute(
            "UPDATE chapter_segments SET text_content = ?, text_hash = ? WHERE id = ?",
            ("Stale changed.", segment_text_hash("Stale changed."), stale_id),
        )
        conn.commit()
        fingerprints = {
            fresh_id: {
                "text_hash": segment_text_hash("Fresh."),
                "character_id": None,
                "speaker_profile_name": None,
            },
            stale_id: {
                "text_hash": segment_text_hash("Stale original."),
                "character_id": None,
                "speaker_profile_name": None,
            },
        }

    result = write_back_segment_audio_guarded(fingerprints, "/tmp/group.wav", chapter_id)

    assert set(result["applied"]) == {fresh_id}
    assert set(result["stale"]) == {stale_id}


def test_mid_render_cue_change_is_caught_as_stale(db_path, tmp_path, monkeypatch):
    """R1: a cue or stage-direction change while a render is in flight must
    discard that render's write-back. The fingerprint comes from the real
    script builder, so this also pins that it captures performance_data."""
    from app.api.routers.generation_shared import _build_script_for_chapter
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import get_chapter_segments, sync_chapter_segments, update_segment

    monkeypatch.setattr("app.core.config.PROJECTS_DIR", tmp_path)
    pid = create_project("P-cue", "/tmp")
    cid = create_chapter(pid, "C-cue", "She waits.")
    sync_chapter_segments(cid, "She waits.")
    seg_id = get_chapter_segments(cid)[0]["id"]
    update_segment(seg_id, performance_data={"kind": "narration"})

    script = _build_script_for_chapter(cid, pid, default_profile=None, safe_mode=False)
    fingerprints = script[0]["fingerprints"]

    # The cue changes while the render for the old cue is still running.
    update_segment(seg_id, performance_data={"kind": "stage_direction"})
    update_segment(seg_id, audio_status="processing")

    result = write_back_segment_audio_guarded(fingerprints, "/tmp/cue.wav", cid)

    assert result == {"applied": [], "stale": [seg_id]}
    with get_connection() as conn:
        assert _fetch_segment(conn, seg_id)["audio_status"] != "done"


def _seed_character_line(tmp_path, monkeypatch, *, character_profile="AliceVoice"):
    """A line voiced through its character: character_id set, own voice NULL."""
    from app.db.chapters import create_chapter
    from app.db.projects import create_project
    from app.db.segments import get_chapter_segments, sync_chapter_segments

    monkeypatch.setattr("app.core.config.PROJECTS_DIR", tmp_path)
    pid = create_project("P-char", "/tmp")
    cid = create_chapter(pid, "C-char", "Alice speaks.")
    sync_chapter_segments(cid, "Alice speaks.")
    seg_id = get_chapter_segments(cid)[0]["id"]
    char_id = str(uuid.uuid4())
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO characters (id, project_id, name, speaker_profile_name) VALUES (?, ?, ?, ?)",
            (char_id, pid, "Alice", character_profile),
        )
        conn.execute(
            "UPDATE chapter_segments SET character_id = ?, speaker_profile_name = NULL WHERE id = ?",
            (char_id, seg_id),
        )
        conn.commit()
    return pid, cid, seg_id, char_id


def test_line_voiced_through_its_character_passes_the_guard(db_path, tmp_path, monkeypatch):
    """#523, R1: get_chapter_segments fills speaker_profile_name with the
    character's voice, so the fingerprint carried "AliceVoice" while the guard
    compared it with the NULL column and rejected every such line."""
    from app.api.routers.generation_shared import _build_script_for_chapter

    pid, cid, seg_id, _char_id = _seed_character_line(tmp_path, monkeypatch)
    script = _build_script_for_chapter(cid, pid, default_profile="Narrator", safe_mode=False)

    result = write_back_segment_audio_guarded(script[0]["fingerprints"], "/tmp/alice.wav", cid)

    assert result == {"applied": [seg_id], "stale": []}
    with get_connection() as conn:
        assert _fetch_segment(conn, seg_id)["audio_status"] == "done"


def test_raw_rows_fingerprint_the_same_as_resolved_rows(db_path, tmp_path, monkeypatch):
    """#523: a script built from raw rows (load_chunk_segments, where the
    character's voice sits in character_speaker_profile_name) passes too."""
    from app.core.config import get_chapter_dir
    from app.domain.chunk_groups import build_script_entry_for_group, load_chunk_segments, rows_as_groups

    pid, cid, seg_id, _char_id = _seed_character_line(tmp_path, monkeypatch)
    group = rows_as_groups(load_chunk_segments(cid), "Narrator")[0]
    entry = build_script_entry_for_group(group, get_chapter_dir(pid, cid), default_profile="Narrator", safe_mode=False)

    assert write_back_segment_audio_guarded(entry["fingerprints"], "/tmp/alice.wav", cid)["applied"] == [seg_id]


def test_character_voice_change_mid_render_is_stale(db_path, tmp_path, monkeypatch):
    """#523: the guard now sees the voice the line actually renders with, so
    recasting its character while the render is in flight discards it."""
    from app.api.routers.generation_shared import _build_script_for_chapter

    pid, cid, seg_id, char_id = _seed_character_line(tmp_path, monkeypatch)
    script = _build_script_for_chapter(cid, pid, default_profile="Narrator", safe_mode=False)
    with get_connection() as conn:
        conn.execute("UPDATE characters SET speaker_profile_name = 'BobVoice' WHERE id = ?", (char_id,))
        conn.commit()

    assert write_back_segment_audio_guarded(script[0]["fingerprints"], "/tmp/alice.wav", cid)["stale"] == [seg_id]
