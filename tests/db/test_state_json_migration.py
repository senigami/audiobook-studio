import json
from unittest.mock import patch

from app.db.migration import migrate_state_json_to_db
from app.db.performance import get_render_history


def test_v1_state_json_is_rewritten_and_render_history_imported(tmp_path):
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
                    "completed_at": 1700000000.0,
                },
            ],
        },
    }))

    with patch("app.core.config.BASE_DIR", tmp_path):
        migrate_state_json_to_db()

    cleaned = json.loads(state_file.read_text())
    assert cleaned["settings"] == {"keep": "me"}
    assert "performance_metrics" not in cleaned

    history = get_render_history()
    assert len(history) == 1
    assert history[0]["engine"] == "xtts"
    assert history[0]["chars"] == 1200
    assert history[0]["synthesis_duration_seconds"] == 80.0
