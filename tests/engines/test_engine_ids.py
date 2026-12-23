import pytest

from app.engines import engine_ids


@pytest.mark.parametrize("good", ["xtts", "mixed", "ab", "a" + "b" * 14, "v0x"])
def test_valid_ids(good):
    assert engine_ids.is_valid_engine_id(good)


@pytest.mark.parametrize("bad", ["my_tts", "a", "Xtts", "1abc", "a-b", "", "a" * 16, "../x", None, 5])
def test_invalid_ids(bad):
    assert not engine_ids.is_valid_engine_id(bad)


@pytest.mark.parametrize("folder, ok", [("tts_xtts", True), ("tts_my_tts", False), ("xtts", False)])
def test_plugin_folder_rule(folder, ok):
    assert engine_ids.is_valid_plugin_folder(folder) is ok
