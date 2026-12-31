"""A check that loads the model must not become the engine's recorded speed (#782)."""

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.tts_server.verification import verify_plugin


@pytest.mark.parametrize("warm, recorded", [(False, 0), (True, 1), (None, 1)])
def test_only_a_check_on_a_loaded_model_records_a_speed(tmp_path, warm, recorded):
    engine = SimpleNamespace(run_test=lambda: SimpleNamespace(ok=True, message=None))
    if warm is not None:
        engine.model_warm = lambda: warm
    plugin = SimpleNamespace(engine_id="mocka", engine=engine, plugin_dir=tmp_path, manifest={"engine_id": "mocka", "behavior": {}})

    with patch("app.db.performance.record_render_sample") as record:
        assert verify_plugin(plugin).ok

    assert record.call_count == recorded
