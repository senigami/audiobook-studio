"""Issue #200 A2: the two lexicon capabilities plugins need from the SDK.

``apply_lexicon`` is a pure text function and lives in the SDK itself
(``studio_plugin_sdk.text``), so a plugin never reaches into ``app.*`` for it.
``get_lexicon`` is a Studio-owned read and is exposed on the plugin context,
shaped like the already-shipped ``get_chapter_segments``.
"""
from __future__ import annotations

from unittest.mock import patch

from studio_plugin_sdk import StudioPluginContext
from studio_plugin_sdk.text import apply_lexicon


def _ctx() -> StudioPluginContext:
    return StudioPluginContext(engine_id="xtts")


# ---------------------------------------------------------------------------
# apply_lexicon: real implementation, in the SDK, stdlib-only
# ---------------------------------------------------------------------------


def test_apply_lexicon_substitutes_whole_words_case_insensitively():
    entries = [{"word": "cat", "replacement": "kitten"}]
    assert apply_lexicon("The Cat sat on the concatenation.", entries) == (
        "The kitten sat on the concatenation."
    )


def test_app_path_is_the_same_function_not_a_copy():
    """app.utils.text.lexicon is a re-export shim: one implementation, not two."""
    from app.utils.text import lexicon as app_lexicon
    assert app_lexicon.apply_lexicon is apply_lexicon


# ---------------------------------------------------------------------------
# ctx.get_lexicon: project pronunciation entries
# ---------------------------------------------------------------------------

def test_ctx_get_lexicon_returns_entries_for_project():
    rows = [{"word": "Aeryn", "replacement": "AIR-in"}]
    with patch("app.db.lexicon.get_lexicon", return_value=rows) as m:
        result = _ctx().get_lexicon("proj-1")
    m.assert_called_once_with("proj-1")
    assert result == rows
