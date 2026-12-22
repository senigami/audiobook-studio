"""#388: a non-bake chapter render resumes past segments that already validate.

Only the bake path wired ``needs_render_fn`` / ``resolve_existing_output_fn``,
so a non-bake resume after a cancel re-rendered finished segments. Completion
is decided by validated artifact metadata (a real WAV plus a done row pointing
at it), never by the file merely existing.
"""

from __future__ import annotations

import wave
from unittest.mock import patch

import pytest

from app.api.routers.generation_shared import _build_chapter_synthesis_task
from app.core.config import get_chapter_dir
from app.db.chapters import create_chapter
from app.db.projects import create_project


def _wav(path, seconds: float = 1.0) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(22050)
        wf.writeframes(b"\x00\x00" * int(22050 * seconds))


def _task(pid, cid, segments, **kw):
    with patch("app.db.segments.get_chapter_segments", return_value=segments), \
         patch("app.api.routers.generation_shared.create_orchestrator"):
        return _build_chapter_synthesis_task(
            task_id="t-resume", engine_id="xtts", chapter_id=cid, project_id=pid,
            output_path="out.wav", active_profile=None, text_content="a b", voice_ref=None,
            display_title="T", is_bake=kw.pop("is_bake", False), safe_mode=True, make_mp3=False,
            synthesis_settings={}, **kw,
        )


def _setup(tmp_path):
    pid = create_project("P-resume")
    cid = create_chapter(pid, "C-resume", text_content="One. Two.")
    chapter_dir = get_chapter_dir(pid, cid)
    seg = lambda sid, status, path: {  # noqa: E731
        "id": sid, "chapter_id": cid, "segment_order": int(sid[-1]), "text_content": "x.",
        "audio_status": status, "audio_file_path": path, "character_id": None, "kind": "spoken",
    }
    _wav(chapter_dir / "segments" / "s1.wav")
    # s2 has a done row but a file that is not a valid artifact (empty).
    (chapter_dir / "segments" / "s2.wav").write_bytes(b"")
    segments = [seg("s1", "done", "s1.wav"), seg("s2", "done", "s2.wav"), seg("s3", "pending", None)]
    return pid, cid, segments


def test_non_bake_resume_skips_only_validated_done_groups(orchestrator, tmp_path):
    """R1 revert-check: before the fix `_needs_render_fn` is None for non-bake."""
    pid, cid, segments = _setup(tmp_path)
    task = _task(pid, cid, segments)

    assert task._needs_render_fn is not None
    groups = task._build_groups()
    verdict = {g["segments"][0]["id"]: task._needs_render_fn(g) for g in groups}
    assert verdict == {"s1": False, "s2": True, "s3": True}
    done_group = next(g for g in groups if g["segments"][0]["id"] == "s1")
    assert task._resolve_existing_output_fn(done_group).endswith("s1.wav")


def test_force_rerender_non_bake_still_renders_everything(orchestrator, tmp_path):
    pid, cid, segments = _setup(tmp_path)
    task = _task(pid, cid, segments, force_rerender=True)
    assert task._needs_render_fn is None


def test_force_rerender_bake_renders_everything(orchestrator, tmp_path):
    """#424 / #462: bake plus force_rerender no longer skips finished groups
    (queue-jobs spec 3.7). R1 revert-check: before the fix this was not None."""
    pid, cid, segments = _setup(tmp_path)
    task = _task(pid, cid, segments, is_bake=True, force_rerender=True)
    assert task._needs_render_fn is None
    assert task._resolve_existing_output_fn is None


def test_bake_without_force_still_skips_validated_groups(orchestrator, tmp_path):
    pid, cid, segments = _setup(tmp_path)
    task = _task(pid, cid, segments, is_bake=True)
    assert task._needs_render_fn is not None
