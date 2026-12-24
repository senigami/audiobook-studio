import pytest
import os
from app.db.core import init_db

@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)

@pytest.fixture
def clean_db(tmp_path):
    db_path = str(tmp_path / "test_api_chapters.db")
    if os.path.exists(db_path):
        os.unlink(db_path)
    os.environ["DB_PATH"] = db_path
    import app.db.core
    import importlib
    importlib.reload(app.db.core)
    init_db()
    # #232 Task 009: this fixture points DB_PATH at its own file and never ran
    # the versioned schema migrations (unlike the session-wide autouse
    # clean_storage fixture in conftest.py) -- start_offset/end_offset/text_hash
    # didn't exist here, silently exercising sync_chapter_segments' pre-#232
    # fallback path instead of the real render-block schema every other test
    # (and production) runs against.
    from app.core.boot import run_schema_migrations
    run_schema_migrations()

    from app.db.state import update_settings
    update_settings({"default_speaker_profile": "DefaultVoice"})

    yield
    if os.path.exists(db_path):
        os.unlink(db_path)

def test_chapter_list_and_create(clean_db, client):
    from app.db.projects import create_project
    pid = create_project("TestProj")

    response = client.post(f"/api/projects/{pid}/chapters", data={"title": "Chapter 1", "text_content": "Content"})
    assert response.status_code == 200
    cid = response.json()["chapter"]["id"]

    response = client.get(f"/api/projects/{pid}/chapters")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    assert data[0]["title"] == "Chapter 1"

def test_get_chapter_rejects_mismatched_project_id(clean_db, client):
    """A chapter fetched with a project_id it doesn't belong to must 404,
    not silently return another project's chapter data."""
    from app.db.projects import create_project
    pid_a = create_project("ProjectA")
    pid_b = create_project("ProjectB")
    cid = client.post(
        f"/api/projects/{pid_a}/chapters", data={"title": "A1", "text_content": "Content"}
    ).json()["chapter"]["id"]

    # No project_id passed: unscoped lookup still works.
    response = client.get(f"/api/chapters/{cid}")
    assert response.status_code == 200

    # Correct project_id: still works.
    response = client.get(f"/api/chapters/{cid}", params={"project_id": pid_a})
    assert response.status_code == 200

    # Wrong project_id: must 404, not return project A's chapter.
    response = client.get(f"/api/chapters/{cid}", params={"project_id": pid_b})
    assert response.status_code == 404


def test_chapter_crud(clean_db, client):
    from app.db.projects import create_project
    pid = create_project("TestProj")
    cid = client.post(f"/api/projects/{pid}/chapters", data={"title": "C1", "text_content": "T1"}).json()["chapter"]["id"]

    # Get chapter
    response = client.get(f"/api/chapters/{cid}")
    assert response.status_code == 200
    assert response.json()["title"] == "C1"

    # Update chapter
    base = client.get(f"/api/chapters/{cid}").json()["text_revision"]
    response = client.put(f"/api/chapters/{cid}", data={"title": "C1 Updated", "text_content": "T1 Updated", "base_revision": base})
    assert response.status_code == 200

    response = client.put(f"/api/chapters/{cid}", data={"speaker_profile_name": "XTTS Voice"})
    assert response.status_code == 200
    assert response.json()["chapter"]["speaker_profile_name"] == "XTTS Voice"

    response = client.get(f"/api/chapters/{cid}")
    assert response.status_code == 200
    assert response.json()["speaker_profile_name"] == "XTTS Voice"

    response = client.put(f"/api/chapters/{cid}", data={"speaker_profile_name": "__USE_DEFAULT__"})
    assert response.status_code == 200
    assert response.json()["chapter"]["speaker_profile_name"] is None

    response = client.get(f"/api/chapters/{cid}")
    assert response.status_code == 200
    assert response.json()["speaker_profile_name"] is None

    # Delete chapter
    response = client.delete(f"/api/chapters/{cid}")
    assert response.status_code == 200

def test_chapter_segments_sync_and_update(clean_db, client):
    from app.db.projects import create_project
    from app.db.chapters import create_chapter
    from app.db.segments import get_chapter_segments
    pid = create_project("P1")
    cid = create_chapter(pid, "C1", "Hello world.")

    # Sync segments
    from app.db.segments import sync_chapter_segments
    sync_chapter_segments(cid, "Hello. How are you?")

    # List segments
    response = client.get(f"/api/chapters/{cid}/segments")
    assert response.status_code == 200
    segs = response.json()["segments"]
    assert len(segs) > 0
    sid = segs[0]["id"]

    # #232 Task 009: segment_order is a derived-on-write convenience column
    # now (ordering authority is start_offset, per 01-map.md) with zero
    # frontend readers -- the API stops serving it even though the DB column
    # itself stays (segment_order remains a real, populated column; this is
    # a payload-shape change, not a schema change).
    assert "segment_order" not in segs[0]
    assert "start_offset" in segs[0]

    # Update segment
    response = client.put(f"/api/segments/{sid}", json={"text_content": "Updated segment text"})
    assert response.status_code == 200
    assert get_chapter_segments(cid)[0]["text_content"] == "Updated segment text"

    # Reject unknown fields rather than passing them through as raw SQL column
    # names (app.api.routers.chapters.SEGMENT_UPDATE_ALLOWED_FIELDS)
    response = client.put(f"/api/segments/{sid}", json={"text_content": "x", "evil_column": "y"})
    assert response.status_code == 400
    assert "evil_column" in response.json()["detail"]
    # The allowed field must not have been applied either — the whole request is rejected
    assert get_chapter_segments(cid)[0]["text_content"] != "x"

    # Bulk status update without a backing file gets normalized back to
    # unprocessed when segments are reloaded from the DB/disk view.
    response = client.post(f"/api/chapters/{cid}/segments/bulk-status", json={"segment_ids": [sid], "status": "done"})
    assert response.status_code == 200
    assert get_chapter_segments(cid)[0]["audio_status"] == "unprocessed"

    # Bulk update
    response = client.post("/api/segments/bulk-update", json={"segment_ids": [sid], "updates": {"audio_status": "done"}})
    assert response.status_code == 200

    # Reject unknown fields on the bulk route too — same raw-SQL-column hazard
    # as PUT /segments/{id} (app.api.routers.chapters.SEGMENT_UPDATE_ALLOWED_FIELDS).
    # Uses speaker_profile_name (not audio_status) for the allowed-field assertion
    # below, since audio_status gets normalized back to "unprocessed" on read when
    # there's no backing audio file — that would mask whether the update landed.
    response = client.post(
        "/api/segments/bulk-update",
        json={"segment_ids": [sid], "updates": {"speaker_profile_name": "evil-profile", "evil_column": "x"}},
    )
    assert response.status_code == 400
    assert "evil_column" in response.json()["detail"]
    # The allowed field must not have been applied either — the whole request is rejected
    assert get_chapter_segments(cid)[0]["speaker_profile_name"] != "evil-profile"


def test_export_and_stream(clean_db, tmp_path, client):
    from app.core import config
    from app.db.projects import create_project
    from app.db.chapters import create_chapter
    pid = create_project("P1")
    cid = create_chapter(pid, "C1", "T1")

    # Create a dummy wav
    chapter_dir = config.get_chapter_dir(pid, cid)
    chapter_dir.mkdir(parents=True, exist_ok=True)
    wav_file = chapter_dir / "chapter.wav"
    wav_file.write_bytes(b"RIFF...")

    # Stream
    response = client.get(f"/api/chapters/{cid}/stream")
    assert response.status_code == 200

    # Export sample
    response = client.post(f"/api/chapters/{cid}/export-sample")
    assert response.status_code == 200
    expected_url = f"/api/projects/{pid}/chapters/{cid}/assets/audio"
    assert response.json()["url"].startswith(expected_url)


def test_chapter_asset_route_rejects_path_traversal(clean_db, client):
    from app.db.projects import create_project
    from app.db.chapters import create_chapter

    pid = create_project("P1")
    cid = create_chapter(pid, "C1", "T1")

    for asset_type in ("audio", "segment"):
        response = client.get(
            f"/api/projects/{pid}/chapters/{cid}/assets/{asset_type}",
            params={"filename": "../../etc/passwd"},
        )

        assert response.status_code == 404


def test_chapter_update_surfaces_lost_assignments_count(clean_db, client):
    """RC-1 fix, Task 6 API-level test: an ordinary PUT /chapters/{id} text save that
    actually destroys a manual assignment surfaces the count in the JSON response, and
    a save that preserves everything surfaces 0 -- not just the explicit resync route's
    preview."""
    from app.db.projects import create_project
    from app.db.chapters import create_chapter
    from app.db.segments import sync_chapter_segments, get_chapter_segments
    from app.db.characters import create_character
    from app.db import update_segment

    pid = create_project("PLA1")
    cid = create_chapter(pid, "CLA1", "First sentence. Second sentence.")
    sync_chapter_segments(cid, "First sentence. Second sentence.")
    segs = get_chapter_segments(cid)
    second_id = segs[1]["id"]

    villain = create_character(pid, "Villain")
    update_segment(second_id, character_id=villain)

    # A genuine edit to the assigned sentence: real loss.
    base = client.get(f"/api/chapters/{cid}").json()["text_revision"]
    response = client.put(
        f"/api/chapters/{cid}",
        data={"text_content": "First sentence. Completely different text.", "base_revision": base},
    )
    assert response.status_code == 200
    assert response.json()["lost_assignments_count"] == 1

    # A clean save (identical text) reports zero.
    response2 = client.put(
        f"/api/chapters/{cid}",
        data={
            "text_content": "First sentence. Completely different text.",
            "base_revision": response.json()["chapter"]["text_revision"],
        },
    )
    assert response2.status_code == 200
    assert response2.json()["lost_assignments_count"] == 0


def test_sync_segments_route_is_gone(clean_db, client):
    """#531: POST /chapters/{id}/sync-segments had no caller and resynced lines
    against any text without saving it or taking the chapter lock."""
    from app.db.projects import create_project
    from app.db.chapters import create_chapter
    from app.db.segments import sync_chapter_segments, get_chapter_segments

    pid = create_project("PLA2")
    cid = create_chapter(pid, "CLA2", "One. Two.")
    sync_chapter_segments(cid, "One. Two.")
    before = [s["text_content"] for s in get_chapter_segments(cid)]

    response = client.post(f"/api/chapters/{cid}/sync-segments", json={"text": "One. Different."})

    assert response.status_code in (404, 405)
    assert [s["text_content"] for s in get_chapter_segments(cid)] == before


def test_chapter_save_runs_off_the_event_loop(clean_db, client, monkeypatch):
    """R1 (#530): the save route was async but ran the save and its metrics on
    the event loop, so a long chapter blocked every other request."""
    import asyncio
    import app.api.routers.chapters as chapters_router
    from app.db.projects import create_project
    from app.db.chapters import create_chapter, get_chapter

    pid = create_project("Save-thread")
    cid = create_chapter(pid, "C", "Old text.")
    base = get_chapter(cid)["text_revision"]

    on_event_loop = []
    real_metrics = chapters_router.compute_chapter_metrics

    def recording_metrics(text):
        try:
            asyncio.get_running_loop()
            on_event_loop.append(True)
        except RuntimeError:
            on_event_loop.append(False)
        return real_metrics(text)

    monkeypatch.setattr(chapters_router, "compute_chapter_metrics", recording_metrics)
    response = client.put(f"/api/chapters/{cid}", data={"text_content": "New text.", "base_revision": base})

    assert response.status_code == 200
    assert on_event_loop == [False]
    assert get_chapter(cid)["text_content"] == "New text."


def test_character_rollup_counts_lines_and_words_per_book(clean_db, client):
    """#431: the per-book rollup counts each character's lines and words
    across every chapter, reports unassigned lines as the narrator, and says
    where each character's voice comes from."""
    from app.db.projects import create_project, update_project
    from app.db.chapters import create_chapter
    from app.db.segments import sync_chapter_segments, get_chapter_segments
    from app.db.characters import create_character
    from app.db import update_segment

    pid = create_project("Rollup")
    update_project(pid, speaker_profile_name="BookVoice")
    ch1 = create_chapter(pid, "One", "Hello there friend. Second line here. Third.")
    ch2 = create_chapter(pid, "Two", "Another line of words.")
    sync_chapter_segments(ch1, "Hello there friend. Second line here. Third.")
    sync_chapter_segments(ch2, "Another line of words.")
    s1 = get_chapter_segments(ch1)
    s2 = get_chapter_segments(ch2)

    hero = create_character(pid, "Hero", "HeroVoice")
    extra = create_character(pid, "Extra")
    update_segment(s1[0]["id"], character_id=hero)
    update_segment(s1[1]["id"], character_id=hero, speaker_profile_name="Whisper")
    update_segment(s2[0]["id"], character_id=extra)

    response = client.get(f"/api/projects/{pid}/characters/rollup")
    assert response.status_code == 200
    body = response.json()
    by_id = {row["character_id"]: row for row in body["characters"]}

    assert by_id[hero]["line_count"] == 2
    assert by_id[hero]["word_count"] == 6
    assert by_id[hero]["voice_source"] == "character"
    assert by_id[hero]["overridden_line_count"] == 1
    assert by_id[extra]["line_count"] == 1
    assert by_id[extra]["word_count"] == 4
    assert by_id[extra]["voice_source"] == "book"
    assert body["narrator"]["line_count"] == 1
    assert body["narrator"]["word_count"] == 1


def test_character_rollup_voice_source_follows_the_render_cascade(clean_db, client):
    """A character with no voice falls to its chapter's voice, then the book's,
    then the default, exactly as rendering resolves a line."""
    from app.db.projects import create_project, update_project
    from app.db.chapters import create_chapter, update_chapter
    from app.db.segments import sync_chapter_segments, get_chapter_segments
    from app.db.characters import create_character
    from app.db import update_segment

    pid = create_project("Cascade")
    ch_voiced = create_chapter(pid, "Voiced", "One line. Another line.")
    ch_plain = create_chapter(pid, "Plain", "Two line.")
    for cid, text in ((ch_voiced, "One line. Another line."), (ch_plain, "Two line.")):
        sync_chapter_segments(cid, text)
    update_chapter(ch_voiced, speaker_profile_name="ChapterVoice")

    only_chapter = create_character(pid, "OnlyChapter")
    both = create_character(pid, "Both")
    unused = create_character(pid, "Unused")
    update_segment(get_chapter_segments(ch_voiced)[0]["id"], character_id=only_chapter)
    update_segment(get_chapter_segments(ch_voiced)[1]["id"], character_id=both)
    update_segment(get_chapter_segments(ch_plain)[0]["id"], character_id=only_chapter)

    def sources():
        rows = client.get(f"/api/projects/{pid}/characters/rollup").json()["characters"]
        return {r["character_id"]: r["voice_source"] for r in rows}

    assert sources()[only_chapter] == "mixed"  # chapter voice in one chapter, default in the other
    assert sources()[both] == "chapter"
    assert sources()[unused] == "default"

    update_project(pid, speaker_profile_name="BookVoice")
    assert sources()[only_chapter] == "mixed"
    assert sources()[unused] == "book"


def test_character_rollup_lists_the_chapters_each_character_speaks_in(clean_db, client):
    """#502: each rollup row names the chapters (1-based, Contents order) the
    character has lines in, so the cast row can say "Ch 1 to 3"."""
    from app.db.projects import create_project
    from app.db.chapters import create_chapter
    from app.db.segments import sync_chapter_segments, get_chapter_segments
    from app.db.characters import create_character
    from app.db import update_segment

    pid = create_project("Ranges")
    # Created out of order: positions follow sort_order, not creation.
    third = create_chapter(pid, "Three", "Line three.", sort_order=2)
    first = create_chapter(pid, "One", "Line one.", sort_order=0)
    second = create_chapter(pid, "Two", "Line two.", sort_order=1)
    for cid, text in ((first, "Line one."), (second, "Line two."), (third, "Line three.")):
        sync_chapter_segments(cid, text)

    hero = create_character(pid, "Hero")
    silent = create_character(pid, "Silent")
    update_segment(get_chapter_segments(third)[0]["id"], character_id=hero)
    update_segment(get_chapter_segments(first)[0]["id"], character_id=hero)

    rows = client.get(f"/api/projects/{pid}/characters/rollup").json()["characters"]
    by_id = {r["character_id"]: r for r in rows}
    assert by_id[hero]["chapters"] == [1, 3]
    assert by_id[silent]["chapters"] == []


def _make_chapter(client, text="Original text."):
    from app.db.projects import create_project
    pid = create_project("RevProj")
    response = client.post(f"/api/projects/{pid}/chapters", data={"title": "C", "text_content": text})
    return response.json()["chapter"]


def test_chapter_carries_text_revision(clean_db, client):
    chapter = _make_chapter(client)
    assert chapter["text_revision"]
    fetched = client.get(f"/api/chapters/{chapter['id']}").json()
    assert fetched["text_revision"] == chapter["text_revision"]


def test_text_save_with_matching_base_revision_succeeds(clean_db, client):
    chapter = _make_chapter(client)
    response = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Edited text.", "base_revision": chapter["text_revision"]},
    )
    assert response.status_code == 200
    saved = response.json()["chapter"]
    assert saved["text_content"] == "Edited text."
    assert saved["text_revision"] != chapter["text_revision"]


def test_text_save_with_stale_base_revision_is_refused_with_409(clean_db, client):
    chapter = _make_chapter(client)
    # A second window saves first.
    newer = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Newer text.", "base_revision": chapter["text_revision"]},
    ).json()["chapter"]
    response = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Stale overwrite.", "base_revision": chapter["text_revision"]},
    )
    assert response.status_code == 409
    body = response.json()
    assert body["status"] == "conflict"
    assert body["current_revision"] == newer["text_revision"]
    assert client.get(f"/api/chapters/{chapter['id']}").json()["text_content"] == "Newer text."


def test_text_save_without_base_revision_is_refused(clean_db, client):
    """A text save must name the revision it was edited from (#360 P2-12): with
    no base there is nothing to check, so the write could overwrite newer text."""
    chapter = _make_chapter(client)
    response = client.put(f"/api/chapters/{chapter['id']}", data={"text_content": "No base."})
    assert response.status_code == 428
    assert response.json()["status"] == "error"
    assert client.get(f"/api/chapters/{chapter['id']}").json()["text_content"] == "Original text."


def test_text_save_with_empty_base_revision_is_refused(clean_db, client):
    chapter = _make_chapter(client)
    response = client.put(f"/api/chapters/{chapter['id']}", data={"text_content": "Blank base.", "base_revision": ""})
    assert response.status_code == 428
    assert client.get(f"/api/chapters/{chapter['id']}").json()["text_content"] == "Original text."


def test_title_or_voice_save_needs_no_base_revision(clean_db, client):
    chapter = _make_chapter(client)
    response = client.put(f"/api/chapters/{chapter['id']}", data={"title": "Renamed"})
    assert response.status_code == 200
    assert response.json()["chapter"]["title"] == "Renamed"
    assert response.json()["chapter"]["text_content"] == "Original text."


def test_crlf_text_revision_matches_what_the_editor_reads(clean_db, client):
    chapter = _make_chapter(client)
    saved = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Line one.\r\nLine two.", "base_revision": chapter["text_revision"]},
    ).json()["chapter"]
    fetched = client.get(f"/api/chapters/{chapter['id']}").json()
    assert fetched["text_content"] == "Line one.\nLine two."
    assert saved["text_revision"] == fetched["text_revision"]
    # A save based on that read goes through.
    response = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Line one.\nLine three.", "base_revision": fetched["text_revision"]},
    )
    assert response.status_code == 200


def test_line_edit_makes_the_editor_base_stale(clean_db, client):
    chapter = _make_chapter(client, "First line. Second line.")
    segments = client.get(f"/api/chapters/{chapter['id']}/segments").json()["segments"]
    response = client.put(f"/api/segments/{segments[0]['id']}", json={"text_content": "Revised line."})
    assert response.status_code == 200
    stale = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Editor overwrite.", "base_revision": chapter["text_revision"]},
    )
    assert stale.status_code == 409
    assert "Revised line." in client.get(f"/api/chapters/{chapter['id']}").json()["text_content"]


def test_save_response_reports_the_revision_it_wrote_not_a_later_one(clean_db, client, monkeypatch):
    """Another writer landing between the save's commit and its response read must
    not hand the editor that writer's revision, or the next save overwrites it."""
    import app.api.routers.chapters as chapters_router
    from app.db.chapters import update_chapter as real_update_chapter, compute_text_revision

    chapter = _make_chapter(client)

    def save_then_other_writer(chapter_id, **kwargs):
        result = real_update_chapter(chapter_id, **kwargs)
        real_update_chapter(chapter_id, text_content="Other writer's text.")
        return result

    monkeypatch.setattr(chapters_router, "update_chapter", save_then_other_writer)
    saved = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Editor text.", "base_revision": chapter["text_revision"]},
    ).json()["chapter"]
    assert saved["text_revision"] == compute_text_revision("Editor text.")

    monkeypatch.undo()
    next_save = client.put(
        f"/api/chapters/{chapter['id']}",
        data={"text_content": "Editor text, more.", "base_revision": saved["text_revision"]},
    )
    assert next_save.status_code == 409
    assert client.get(f"/api/chapters/{chapter['id']}").json()["text_content"] == "Other writer's text."


def test_segment_routes_refuse_an_unknown_audio_status(clean_db, client):
    """R1 (#531): PUT /segments/{id} and the bulk update wrote any audio_status string."""
    from app.db.projects import create_project
    from app.db.chapters import create_chapter
    from app.db.segments import sync_chapter_segments, get_chapter_segments

    pid = create_project("Status-check")
    cid = create_chapter(pid, "C", "One. Two.")
    sync_chapter_segments(cid, "One. Two.")
    sid = get_chapter_segments(cid)[0]["id"]

    single = client.put(f"/api/segments/{sid}", json={"audio_status": "banana"})
    bulk = client.post("/api/segments/bulk-update", json={"segment_ids": [sid], "updates": {"audio_status": "banana"}})

    assert single.status_code == 400
    assert bulk.status_code == 400
    assert get_chapter_segments(cid)[0]["audio_status"] == "unprocessed"
    assert client.put(f"/api/segments/{sid}", json={"audio_status": "unprocessed"}).status_code == 200
