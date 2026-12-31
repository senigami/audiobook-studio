"""#485: a silent pause is a validated artifact like engine output.

Resume and recovery reuse it (``group_needs_render`` is False), and a text
edit invalidates it so the line renders again instead of keeping stale silence.
"""
from __future__ import annotations

from app.db.chapters import create_chapter
from app.db.projects import create_project
from app.db.segments import get_chapter_segments, update_segment
from app.domain.chunk_groups import render_silent_group, rows_as_groups
from studio_plugin_sdk.context import StudioPluginContext


def _group(cid: str) -> dict:
    return rows_as_groups(get_chapter_segments(cid), "V")[0]


def test_silent_pause_is_reused_then_invalidated_by_a_text_edit():
    from app.core.config import get_chapter_dir

    pid = create_project("Silent Artifact")
    cid = create_chapter(pid, "C", text_content="\u2026")
    chapter_dir = get_chapter_dir(pid, cid)
    ctx = StudioPluginContext("mixed")

    assert ctx.group_needs_render(_group(cid), chapter_dir)
    render_silent_group(_group(cid), chapter_dir)
    assert not ctx.group_needs_render(_group(cid), chapter_dir)

    sid = get_chapter_segments(cid)[0]["id"]
    update_segment(sid, text_content="Now there is something to say.")
    assert ctx.group_needs_render(_group(cid), chapter_dir)
