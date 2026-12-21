import pytest

from app.engines import engine_ids


@pytest.mark.parametrize("good", ["xtts", "mixed", "ab", "a" + "b" * 14, "v0x"])
def test_valid_ids(good):
    assert engine_ids.is_valid_engine_id(good)


@pytest.mark.parametrize("bad", ["my_tts", "a", "Xtts", "1abc", "a-b", "", "a" * 16, "../x", None, 5])
def test_invalid_ids(bad):
    assert not engine_ids.is_valid_engine_id(bad)


def test_plugin_folder_rule():
    assert engine_ids.is_valid_plugin_folder("tts_xtts")
    assert not engine_ids.is_valid_plugin_folder("tts_my_tts")
    assert not engine_ids.is_valid_plugin_folder("xtts")


def test_built_in_allow_list():
    assert engine_ids.is_built_in("mixed")
    assert not engine_ids.is_built_in("xtts")
    assert not engine_ids.is_built_in(None)
