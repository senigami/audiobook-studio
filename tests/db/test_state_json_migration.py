import json
import time
from unittest.mock import patch

from app.db.migration import migrate_state_json_to_db
from app.db.performance import get_render_history


def test_v1_state_json_is_rewritten_and_render_history_imported(tmp_path, monkeypatch):
    state_file = tmp_path / "state.json"
    state_file.write_text(json.dumps({
        "settings": {"xtts_speed": 1.1, "make_mp3": True, "keep": "me"},
        "performance_metrics": {
            "xtts_cps": 14.5,
            "xtts_render_history": [
                {
                    "engine": "xtts",
                    "chars": 1200,
                    "word_count": 200,
                    "segment_count": 4,
                    "duration_seconds": 80.0,
                    "cps": 15.0,
                    "seconds_per_segment": 20.0,
                    "completed_at": time.time() - 3600,
                },
            ],
        },
    }))

    monkeypatch.setattr("app.db.state.STATE_FILE", state_file)
    migrate_state_json_to_db()

    cleaned = json.loads(state_file.read_text())
    assert cleaned["settings"] == {"keep": "me"}
    assert "performance_metrics" not in cleaned

    history = get_render_history()
    assert len(history) == 1
    assert history[0]["engine"] == "xtts"
    assert history[0]["chars"] == 1200
    assert history[0]["synthesis_duration_seconds"] == 80.0


def _v1_state(path, completed_at):
    path.write_text(json.dumps({
        "jobs": {},
        "settings": {"keep": "me"},
        "performance_metrics": {"xtts_render_history": [{
            "engine": "xtts", "chars": 100, "segment_count": 1, "duration_seconds": 10.0,
            "cps": 10.0, "seconds_per_segment": 10.0, "completed_at": completed_at,
        }]},
    }))


def _history_rows(completed_at):
    from app.db.core import get_studio_connection

    with get_studio_connection() as conn:
        return conn.execute(
            "SELECT COUNT(*) FROM render_performance_samples WHERE completed_at = ?", (completed_at,)
        ).fetchone()[0]


def test_job_committed_during_the_cleanup_is_kept(tmp_path, monkeypatch):
    from app.db import legacy_migration
    from app.db.models import Job
    from app.db.state import get_jobs, put_job

    state_file = tmp_path / "state.json"
    _v1_state(state_file, 1796000001.5)
    monkeypatch.setattr("app.db.state.STATE_FILE", state_file)
    real = legacy_migration._record_legacy_performance_history_to_db

    def with_concurrent_writer(history):
        # A job is committed while the import sits between its read and its rewrite.
        put_job(Job(id="live-job", engine="xtts", chapter_file="c.txt", status="queued", created_at=1.0))
        return real(history)

    monkeypatch.setattr(legacy_migration, "_record_legacy_performance_history_to_db", with_concurrent_writer)
    migrate_state_json_to_db()

    assert "live-job" in json.loads(state_file.read_text())["jobs"]
    assert "live-job" in get_jobs()
    assert "performance_metrics" not in json.loads(state_file.read_text())


def test_history_import_adds_no_duplicates_after_a_failed_rewrite(tmp_path, monkeypatch):
    state_file = tmp_path / "state.json"
    _v1_state(state_file, 1796000002.5)
    monkeypatch.setattr("app.db.state.STATE_FILE", state_file)

    with patch("app.db.state_helpers._atomic_write_text", side_effect=OSError("disk full")):
        migrate_state_json_to_db()
    assert _history_rows(1796000002.5) == 1

    migrate_state_json_to_db()
    assert _history_rows(1796000002.5) == 1


def test_v1_speed_calibration_survives_the_state_cleanup(tmp_path, monkeypatch):
    from app.db.state_performance import clear_engine_cps_cache, get_performance_metrics

    clear_engine_cps_cache("xtts")  # the settings table is shared across the session
    state_file = tmp_path / "state.json"
    state_file.write_text(json.dumps({"jobs": {}, "settings": {}, "performance_metrics": {"xtts_cps": 21.5}}))
    monkeypatch.setattr("app.db.state.STATE_FILE", state_file)

    migrate_state_json_to_db()

    assert "performance_metrics" not in json.loads(state_file.read_text())
    assert get_performance_metrics()["engine_cps"]["xtts"] == 21.5


def test_v1_speed_calibration_does_not_replace_a_newer_stored_one(tmp_path, monkeypatch):
    from app.db.state_performance import get_performance_metrics, update_performance_metrics

    update_performance_metrics(engine_cps={"xtts": 30.0})
    state_file = tmp_path / "state.json"
    state_file.write_text(json.dumps({"jobs": {}, "settings": {}, "performance_metrics": {"xtts_cps": 21.5}}))
    monkeypatch.setattr("app.db.state.STATE_FILE", state_file)

    migrate_state_json_to_db()

    assert get_performance_metrics()["engine_cps"]["xtts"] == 30.0
