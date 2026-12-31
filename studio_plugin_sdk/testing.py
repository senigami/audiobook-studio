"""Test double for ``StudioPluginContext``: run plugin code without Studio.

``FakeStudioPluginContext`` implements every public method of
``StudioPluginContext`` over in-memory data, so a plugin's handler can be
unit-tested with no Studio checkout, database or TTS Server. It imports no
``app.*`` module. Seed the data you need, call your plugin, then read back
``fake.calls`` and the stored state.

    fake = FakeStudioPluginContext("myeng")
    fake.voice_settings["narrator"] = {"speed": 1.25}
    handler(fake, job)
    assert fake.job_progress["job1"]["progress"] == 1.0

Public methods that would touch audio files or other processes (stitching,
MP3 conversion, bridge synthesis) record the call and return a success value;
override ``generate_result`` or subclass if a test needs different behaviour.
"""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

from .context import JobResult, JobSpec, StudioPluginContext


class FakeStudioPluginContext(StudioPluginContext):
    """In-memory ``StudioPluginContext``. Every public method is overridden."""

    def __init__(self, engine_id: str = "fake") -> None:
        super().__init__(engine_id)
        self.calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
        self.speaker_wavs: dict[str, list[str]] = {}
        self.voice_profile_dirs: dict[str, str] = {}
        self.voice_settings: dict[str, dict[str, Any]] = {}
        self.chapter_segments: dict[str, list[dict[str, Any]]] = {}
        self.segments: dict[str, dict[str, Any]] = {}
        self.behaviors: dict[str, Any] = {}
        self.settings: dict[str, Any] = {}
        self.lexicons: dict[str, list[dict[str, Any]]] = {}
        self.text_chunk_limits: dict[str, int] = {}
        self.sanitize_categories: dict[str, Any] = {}
        self.cancelled_jobs: set[str] = set()
        self.job_progress: dict[str, dict[str, Any]] = {}
        self.job_fields: dict[str, dict[str, Any]] = {}
        self.queue_rows: dict[str, dict[str, Any]] = {}
        self.events: list[tuple[str, dict[str, Any]]] = []
        self.logs: list[dict[str, Any]] = []
        self.audio_durations: dict[str, float] = {}
        self.base_dir = Path("/fake-studio")
        self.generate_result = 0

    def _record(self, name: str, *args: Any, **kwargs: Any) -> None:
        self.calls.append((name, args, kwargs))

    # -- Job progress ---------------------------------------------------

    def update_job_progress(self, job_id: str, **fields: Any) -> None:  # type: ignore[override]
        self._record("update_job_progress", job_id, **fields)
        self.job_progress.setdefault(job_id, {}).update({k: v for k, v in fields.items() if v is not None})

    def emit_segment_started(self, chapter_id: str, segment_id: str, job_id: str) -> None:
        self.events.append(("segment_started", {"chapter_id": chapter_id, "segment_id": segment_id, "job_id": job_id}))

    def emit_segment_saved(
        self, chapter_id: str, segment_id: str, job_id: str, audio_file_path: str,
        duration_sec: float | None = None,
    ) -> None:
        self.events.append(("segment_saved", {
            "chapter_id": chapter_id, "segment_id": segment_id, "job_id": job_id,
            "audio_file_path": audio_file_path, "duration_sec": duration_sec,
        }))

    def emit_segment_progress(self, chapter_id: str, segment_id: str, job_id: str, progress: float) -> None:
        self.events.append(("segment_progress", {
            "chapter_id": chapter_id, "segment_id": segment_id, "job_id": job_id, "progress": progress,
        }))

    def broadcast_segments_updated(self, chapter_id: str) -> None:
        self.events.append(("segments_updated", {"chapter_id": chapter_id}))

    def update_queue_row(
        self, job_id: str, *, status: str, progress: float,
        eta_seconds: float | None = None, message: str | None = None,
    ) -> None:
        self.queue_rows.setdefault(job_id, {}).update(
            status=status, progress=progress, eta_seconds=eta_seconds, message=message
        )

    # -- Voice profiles -------------------------------------------------

    def get_speaker_wavs(self, profile_name: str) -> list[str]:
        return list(self.speaker_wavs.get(profile_name, []))

    def get_voice_profile_dir(self, profile_name: str) -> str | None:
        return self.voice_profile_dirs.get(profile_name)

    def get_voice_settings(self, profile_name: str) -> dict[str, Any]:
        return dict(self.voice_settings.get(profile_name, {"speed": 1.0}))

    def resolve_voice_preview_inputs(self, profile_name: str, *, engine: str | None = None) -> dict[str, Any]:
        wavs = self.speaker_wavs.get(profile_name, [])
        return {
            "voice_ref": ",".join(wavs) if wavs else None,
            "voice_profile_dir": self.voice_profile_dirs.get(profile_name),
        }

    # -- Segments -------------------------------------------------------

    def get_chapter_segments(self, chapter_id: str) -> list[dict[str, Any]]:
        return [dict(s) for s in self.chapter_segments.get(chapter_id, [])]

    def build_chunk_groups(
        self, segments: list[dict[str, Any]], char_limit: int | None = None,
        *, default_profile: str | None = None,
    ) -> list[dict[str, Any]]:
        return [{"segments": [s], "speaker_profile": s.get("speaker_profile") or default_profile} for s in segments]

    def load_chunk_segments(self, chapter_id: str, char_limit: int) -> list[list[dict[str, Any]]]:
        return self.build_chunk_groups(self.get_chapter_segments(chapter_id), char_limit)  # type: ignore[return-value]

    def group_needs_render(self, group: dict[str, Any], pdir: Path, *, force_rerender: bool = False) -> bool:
        if force_rerender:
            return True
        expected = f"{group['segments'][0]['id']}.wav"
        if not self.is_valid_segment_artifact(Path(pdir) / "segments" / expected):
            return True
        return any(
            s.get("audio_status") != "done" or s.get("audio_file_path") != expected for s in group["segments"]
        )

    def is_valid_segment_artifact(self, path: Path) -> bool:
        path = Path(path)
        return path.is_file() and path.stat().st_size > 0

    def update_segment(self, segment_id: str, **fields: Any) -> None:
        self.segments.setdefault(segment_id, {}).update(fields)

    def update_segments_status_bulk(self, segment_ids: list[str], status: str) -> None:
        for sid in segment_ids:
            self.segments.setdefault(sid, {})["audio_status"] = status

    def cleanup_orphaned_segments(self, chapter_id: str) -> None:
        self._record("cleanup_orphaned_segments", chapter_id)

    def get_chapter_segments_counts(self, chapter_id: str) -> tuple[int, int]:
        rows = self.chapter_segments.get(chapter_id, [])
        return sum(1 for r in rows if r.get("audio_status") == "done"), len(rows)

    # -- Synthesis and audio --------------------------------------------

    def generate_via_bridge(self, engine: str, text: str, out_wav: Path, **kwargs: Any) -> int:
        self._record("generate_via_bridge", engine, text, out_wav, **kwargs)
        return self.generate_result

    def stitch_segments(self, segment_wavs: list[str], out_wav: str, **kwargs: Any) -> int:
        self._record("stitch_segments", segment_wavs, out_wav, **kwargs)
        return 0

    def wav_to_mp3(self, in_wav: str, out_mp3: str, **kwargs: Any) -> int:
        self._record("wav_to_mp3", in_wav, out_mp3, **kwargs)
        return 0

    def get_audio_duration(self, path: str) -> float:
        return self.audio_durations.get(str(path), 0.0)

    def finalize_sample_artifact(self, wav_path: Path) -> Path:
        self._record("finalize_sample_artifact", wav_path)
        return Path(wav_path).with_suffix(".mp3")

    def run_voice_job(self, job: JobSpec) -> JobResult:
        self._record("run_voice_job", job)
        return JobResult(status="done")

    # -- Behavior, settings, text ---------------------------------------

    def get_behavior(self, engine_id: str) -> Any:
        return self.behaviors.get(engine_id, {})

    def get_setting(self, name: str, default: Any = None) -> Any:
        return copy.deepcopy(self.settings.get(name, default))

    def get_lexicon(self, project_id: str) -> list[dict[str, Any]]:
        return [dict(e) for e in self.lexicons.get(project_id, [])]

    def sanitize_text(self, text: str, categories: Any = None) -> str:
        return text

    def split_long_sentences(self, text: str, char_limit: int) -> str:
        return text

    def get_text_chunk_limit(self, engine_id: str) -> int:
        return self.text_chunk_limits.get(engine_id, 500)

    def get_sanitize_categories(self, engine_id: str) -> Any:
        return self.sanitize_categories.get(engine_id)

    # -- Job state and logging ------------------------------------------

    def is_cancelled(self, job_id: str) -> bool:
        return job_id in self.cancelled_jobs

    def log(self, message: str, *, level: str = "info", job_id: str | None = None,
            engine_id: str | None = None) -> None:
        self.logs.append({"message": message, "level": level, "job_id": job_id,
                          "engine_id": engine_id or self._engine_id})

    def update_job_fields(self, job_id: str, *, broadcast: bool = False, **fields: Any) -> None:
        self.job_fields.setdefault(job_id, {}).update(fields)

    def update_queue_item(self, job_id: str, **fields: Any) -> None:
        self.queue_rows.setdefault(job_id, {}).update(fields)

    # -- Paths ----------------------------------------------------------

    def get_plugin_data_dir(self, engine_id: str | None = None) -> str:
        return str(self.base_dir / "plugin_data" / (engine_id or self._engine_id))

    def subprocess_env(self, base: dict[str, str] | None = None) -> dict[str, str]:
        import os
        env = dict(os.environ if base is None else base)
        env["STUDIO_PLUGIN_DATA_DIR"] = self.get_plugin_data_dir()
        return env

    def get_chapter_dir(self, chapter_id: str, project_id: str | None = None) -> str:
        return str(self.base_dir / "projects" / (project_id or "project") / chapter_id)

    def get_voices_dir(self) -> str:
        return str(self.base_dir / "voices")


__all__ = ["FakeStudioPluginContext"]
