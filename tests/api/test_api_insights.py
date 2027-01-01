"""Local insights are computed from this install's own rows."""

from __future__ import annotations

import socket

import pytest

from app.db.core import get_connection, get_studio_connection, init_db
from app.db.performance import record_render_sample


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture
def empty_dbs():
    init_db()
    with get_connection() as conn:
        for table in ("chapter_segments", "processing_queue", "characters", "lexicon", "chapters", "projects"):
            conn.execute(f"DELETE FROM {table}")
        conn.commit()
    with get_studio_connection() as conn:
        conn.execute("DELETE FROM render_performance_samples")
        conn.commit()


def _chapter(chapter_id: str, status: str, words: int, seconds: float) -> None:
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO chapters (id, project_id, title, audio_status, word_count, audio_length_seconds) VALUES (?, 'p1', ?, ?, ?, ?)",
            (chapter_id, chapter_id, status, words, seconds),
        )
        conn.commit()


def _sample(engine: str, voice: str | None, *, audio: float, spent: float, words: int = 100, sample_type: str | None = None) -> None:
    record_render_sample(
        engine=engine, chars=500, segment_count=1, duration_seconds=spent, synthesis_duration_seconds=spent,
        audio_duration_seconds=audio, word_count=words, speaker_profile=voice, sample_type=sample_type,
    )


def test_an_empty_install_reports_zeroes_and_a_version(empty_dbs, client):
    data = client.get("/api/system/insights").json()
    assert data["insights_version"] == 1
    assert data["library"] == {"books": 0, "chapters": 0, "chapters_rendered": 0, "words_rendered": 0, "audio_seconds": 0.0}
    assert data["render_speed"] == []
    assert data["voices"] == []


def test_words_and_hours_count_only_rendered_chapters(empty_dbs, client):
    with get_connection() as conn:
        conn.execute("INSERT INTO projects (id, name) VALUES ('p1', 'Book')")
        conn.commit()
    _chapter("c1", "done", 1200, 480.0)
    _chapter("c2", "done", 800, 320.0)
    _chapter("c3", "unprocessed", 5000, 0.0)

    library = client.get("/api/system/insights").json()["library"]

    assert library == {"books": 1, "chapters": 3, "chapters_rendered": 2, "words_rendered": 2000, "audio_seconds": 800.0}


def test_render_speed_is_audio_made_per_second_of_rendering_by_engine(empty_dbs, client):
    _sample("fast", "Aria", audio=120.0, spent=60.0)
    _sample("fast", "Aria", audio=60.0, spent=30.0)
    _sample("slow", "Bram", audio=30.0, spent=60.0)

    speeds = {row["engine"]: row for row in client.get("/api/system/insights").json()["render_speed"]}

    assert speeds["fast"]["renders"] == 2
    assert speeds["fast"]["speed_ratio"] == 2.0
    assert speeds["slow"]["speed_ratio"] == 0.5


def test_a_render_with_no_measured_audio_has_no_speed(empty_dbs, client):
    record_render_sample(engine="bare", chars=100, segment_count=1, duration_seconds=10.0, synthesis_duration_seconds=10.0)

    speed = client.get("/api/system/insights").json()["render_speed"][0]

    assert speed["speed_ratio"] is None
    assert speed["chars_per_second"] == 10.0


def test_a_render_with_no_measured_audio_does_not_slow_the_measured_ones(empty_dbs, client):
    _sample("fast", "Aria", audio=100.0, spent=10.0)
    record_render_sample(engine="fast", chars=100, segment_count=1, duration_seconds=10.0, synthesis_duration_seconds=10.0)

    speed = client.get("/api/system/insights").json()["render_speed"][0]

    assert speed["renders"] == 2
    assert speed["speed_ratio"] == 10.0


def test_voice_usage_totals_each_voice_and_leaves_out_engine_checks(empty_dbs, client):
    _sample("fast", "Aria", audio=120.0, spent=60.0, words=300)
    _sample("fast", "Aria", audio=60.0, spent=30.0, words=150)
    _sample("fast", "Bram", audio=30.0, spent=20.0, words=80)
    _sample("fast", "Checker", audio=5.0, spent=5.0, sample_type="verification")
    _sample("fast", None, audio=5.0, spent=5.0)

    voices = client.get("/api/system/insights").json()["voices"]

    assert voices == [
        {"voice": "Aria", "renders": 2, "words": 450, "audio_seconds": 180.0},
        {"voice": "Bram", "renders": 1, "words": 80, "audio_seconds": 30.0},
    ]


def test_a_failed_read_is_an_error_and_never_zeroes(empty_dbs, client, monkeypatch):
    import sqlite3

    _sample("fast", "Aria", audio=100.0, spent=10.0)

    def broken():
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr("app.db.insights.get_studio_connection", broken)

    response = client.get("/api/system/insights")

    assert response.status_code == 500
    assert "render_speed" not in response.json()


def test_insights_open_no_network_connection(empty_dbs, client, monkeypatch):
    def refuse(*_args, **_kwargs):
        raise AssertionError("insights must not open a network connection")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)

    assert client.get("/api/system/insights").status_code == 200
