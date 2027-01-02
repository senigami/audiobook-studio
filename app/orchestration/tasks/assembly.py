"""Assembly task for Studio 2.0.

Encodes rendered chapter audio as a project audiobook.
"""

from __future__ import annotations

import logging
from collections import deque
import threading
import time
from pathlib import Path
from typing import List

from app.utils.pathing import secure_join_flat

from .base import StudioTask, TaskContext, TaskResult

from app.orchestration.failure_message import failure_message

logger = logging.getLogger(__name__)

INTERRUPTED_MESSAGE = "Audiobook assembly was interrupted when the app stopped. Start it again to rebuild."


_project_locks: dict[str, threading.Lock] = {}
_project_locks_guard = threading.Lock()


def _project_lock(folder: Path) -> threading.Lock:
    with _project_locks_guard:
        return _project_locks.setdefault(str(folder), threading.Lock())


def _last_error_line(lines) -> str:
    """The reason text of the last ffmpeg line that reads like an error.

    Only the text after the last ": " is kept, and only when it holds no path
    separator, so no folder or user name can reach a job message.
    """
    keywords = ("error", "invalid", "no such", "failed", "could not", "missing", "unable")
    candidates = [ln for ln in lines if any(k in ln.lower() for k in keywords)]
    if not candidates:
        return ""
    reason = candidates[-1].rsplit(": ", 1)[-1].strip()
    if "/" in reason or "\\" in reason:
        return ""
    return reason[:300]


def cleanup_interrupted_assembly(project_id: str) -> None:
    """Remove the temporary files an assembly that died with the app left behind.

    Finished books and finished caches never carry the temporary suffix, so
    only unfinished work is removed.
    """
    from app.core.config import get_project_m4b_dir  # noqa: PLC0415
    from app.engines.audiobook_utils import PARTIAL_SUFFIX  # noqa: PLC0415

    try:
        m4b_dir = get_project_m4b_dir(project_id)
    except ValueError:
        return
    if not m4b_dir.is_dir():
        return
    from app.engines.export_presets import remove_assembly_temp_dirs, remove_finished_chapter_caches  # noqa: PLC0415

    remove_assembly_temp_dirs(m4b_dir)
    remove_finished_chapter_caches(m4b_dir)
    names = [p.name for p in m4b_dir.glob(f"*{PARTIAL_SUFFIX}")]
    for name in names:
        try:
            secure_join_flat(m4b_dir, name).unlink(missing_ok=True)
        except (ValueError, OSError):
            logger.warning("Could not remove %s left by an interrupted assembly", name, exc_info=True)


class AssemblyTask(StudioTask):
    """Assembles chapter audio into an M4B audiobook."""

    def __init__(
        self,
        *,
        task_id: str,
        output_path: Path,
        project_id: str | None = None,
        book_title: str | None = None,
        author: str | None = None,
        narrator: str | None = None,
        chapters: List[dict] | None = None,
        cover_path: Path | None = None,
        export_preset: dict | None = None,
        silence_trim: str = "off",
        normalize_loudness: bool = False,
    ) -> None:
        """Initialize the assembly task.

        Args:
            task_id: Unique task identifier.
            output_path: Absolute path where the merged file should be saved.
            project_id: Optional project ownership.
            book_title: Metadata title.
            author: Metadata author.
            narrator: Metadata narrator.
            chapters: List of chapter metadata {filename, title}.
            cover_path: Path to the cover image.
            export_preset: Resolved export preset; None writes the M4B audiobook.
            silence_trim: Silence trim strength applied to each chapter on the way in.
            normalize_loudness: Bring each chapter to the loudness target on the way in.
        """
        self.task_id = task_id
        self.output_path = output_path
        self.project_id = project_id
        self.book_title = book_title
        self.author = author
        self.narrator = narrator
        self.chapters = chapters
        self.cover_path = cover_path
        self.export_preset = export_preset
        self.silence_trim = silence_trim or "off"
        self.normalize_loudness = bool(normalize_loudness)
        self._submitted_at = time.monotonic()
        self._cancelled = False
        self._running = False
        self._state_lock = threading.Lock()

    def validate(self) -> None:
        """Validate assembly inputs."""
        if not self.task_id:
            raise ValueError("task_id is required")
        if not self.output_path:
            raise ValueError("output_path is required")

        if not self.book_title:
            raise ValueError("book_title is required for audiobook assembly")

    @property
    def prefers_local_execution(self) -> bool:
        """Assembly tasks execute run() locally and manage their own engine calls."""
        return True

    def describe(self) -> TaskContext:
        """Describe assembly identity."""
        payload = {
            "output_path": str(self.output_path),
            "book_title": self.book_title,
            "author": self.author,
            "narrator": self.narrator,
            "chapters": self.chapters,
            "cover_path": str(self.cover_path) if self.cover_path else None,
            "export_preset": self.export_preset,
            "silence_trim": self.silence_trim,
            "normalize_loudness": self.normalize_loudness,
        }

        return TaskContext(
            task_id=self.task_id,
            task_type="assembly",
            project_id=self.project_id,
            payload=payload,
            submitted_at=self._submitted_at,
        )

    @classmethod
    def from_task_context(cls, context: TaskContext) -> AssemblyTask:
        """Reconstruct task from context."""
        payload = context.payload or {}
        return cls(
            task_id=context.task_id,
            output_path=Path(payload["output_path"]),
            project_id=context.project_id,
            book_title=payload.get("book_title"),
            author=payload.get("author"),
            narrator=payload.get("narrator"),
            chapters=payload.get("chapters"),
            cover_path=Path(payload["cover_path"]) if payload.get("cover_path") else None,
            export_preset=payload.get("export_preset"),
            silence_trim=payload.get("silence_trim") or "off",
            normalize_loudness=bool(payload.get("normalize_loudness")),
        )

    def run(self) -> TaskResult:
        """Execute assembly via app.engines."""
        from app.storage.manager import get_storage_manager  # noqa: PLC0415

        # Defence at the point of action (issue #218): refuse to hand ffmpeg an
        # output_path outside the app's storage roots regardless of who built
        # it or how it got here -- input_folder (ffmpeg's read directory) is
        # derived from output_path.parent below, so this is the single check
        # that closes both the write and the read side of the escape.
        storage = get_storage_manager()
        if not storage.is_safe(self.output_path):
            logger.error(
                "AssemblyTask %s refused: output_path resolves outside storage roots: %s",
                self.task_id,
                self.output_path,
            )
            return TaskResult(status="failed", message="Assembly output path is invalid.")

        recent_lines: deque[str] = deque(maxlen=20)
        sink = getattr(self, "_output_sink", None)

        def on_output(line: str) -> None:
            if line.strip():
                logger.debug("[assembly] %s", line.strip())
                recent_lines.append(line.strip())
                if callable(sink):
                    sink(line)

        def cancel_check() -> bool:
            return self._cancelled

        with self._state_lock:
            already_cancelled = self._cancelled
            self._running = not already_cancelled
        if already_cancelled:
            self._remove_partial_output()
            return TaskResult(status="cancelled", message="Assembly cancelled.")

        # One assembly per project at a time: runs share cache file names, and
        # a cancelled run must not delete a cache another run is reading.
        project_lock = _project_lock(self.output_path.parent)
        announced = False
        status_sink = getattr(self, "_status_sink", None)
        while not project_lock.acquire(timeout=0.2):
            if not announced:
                announced = True
                if callable(status_sink):
                    status_sink("Waiting for another assembly of this book to finish.", "waiting_for_prior_task")
            if self._cancelled:
                break
        else:
            try:
                if announced and callable(status_sink):
                    # Replace the waiting frame so the live overlay stops showing it.
                    status_sink("Assembling audiobook.", "assembly_started")
                return self._run_locked(on_output, cancel_check, recent_lines)
            finally:
                project_lock.release()
        with self._state_lock:
            self._running = False
        self._remove_partial_output()
        return TaskResult(status="cancelled", message="Assembly cancelled.")

    def _run_locked(self, on_output, cancel_check, recent_lines) -> TaskResult:
        try:
            input_folder = self.output_path.parent
            # A restored book (the demo, for one) arrives without this folder.
            input_folder.mkdir(parents=True, exist_ok=True)
            rc = self._assemble(input_folder, on_output, cancel_check)

            # Once the finished book has been renamed into place it is whole, so
            # a cancel that arrives after that point does not undo it.
            if rc == 0 and self.output_path.exists():
                return TaskResult(status="completed")

            if self._cancelled:
                self._remove_partial_output()
                return TaskResult(status="cancelled", message="Assembly cancelled.")

            self._remove_partial_output()
            reason = _last_error_line(recent_lines)
            return TaskResult(
                status="failed",
                message=f"Assembly failed with exit code {rc}" + (f": {reason}" if reason else ""),
            )
        except Exception as exc:
            self._remove_partial_output()
            if self._cancelled:
                return TaskResult(status="cancelled", message="Assembly cancelled.")
            return TaskResult(
                status="failed",
                message=failure_message(exc, where=f"AssemblyTask {self.task_id} failed", generic="Assembly failed."),
            )
        finally:
            with self._state_lock:
                self._running = False

    def _needs_finishing(self) -> bool:
        return self.silence_trim != "off" or self.normalize_loudness

    def _assemble(self, input_folder: Path, on_output, cancel_check) -> int:
        if not self._needs_finishing():
            return self._encode(input_folder, self.chapters, on_output, cancel_check)

        import shutil  # noqa: PLC0415
        import tempfile  # noqa: PLC0415

        from app.engines.audio_finishing import finish_chapters  # noqa: PLC0415
        from app.engines.export_presets import ASSEMBLY_TEMP_PREFIX, remove_finished_chapter_caches  # noqa: PLC0415

        # Finished copies live only for this run; the rendered chapters are read, never written.
        workdir = Path(tempfile.mkdtemp(prefix=ASSEMBLY_TEMP_PREFIX, dir=input_folder))
        try:
            chapters = finish_chapters(
                self.chapters or [], workdir,
                silence_trim=self.silence_trim,
                normalize_loudness=self.normalize_loudness,
                on_output=on_output, cancel_check=cancel_check,
            )
            if chapters is None:
                return 1
            return self._encode(input_folder, chapters, on_output, cancel_check)
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
            remove_finished_chapter_caches(input_folder)

    def _encode(self, input_folder: Path, chapters, on_output, cancel_check) -> int:
        from app.engines.audiobook_utils import assemble_audiobook  # noqa: PLC0415

        preset = self.export_preset or {}
        cover = str(self.cover_path) if self.cover_path else None
        if preset.get("format", "m4b") != "m4b":
            from app.engines.export_presets import assemble_mp3_export  # noqa: PLC0415

            return assemble_mp3_export(
                chapters=chapters or [],
                output_path=self.output_path,
                preset=preset,
                book_title=self.book_title or "Untitled",
                author=self.author,
                on_output=on_output,
                cancel_check=cancel_check,
                cover_path=cover,
            )
        # Passed only when set, so the default assembly call is what it always was.
        extra = {"bitrate_kbps": preset["bitrate_kbps"]} if preset.get("bitrate_kbps") else {}
        return assemble_audiobook(
            input_folder=input_folder,
            book_title=self.book_title or "Untitled",
            output_m4b=self.output_path,
            on_output=on_output,
            cancel_check=cancel_check,
            author=self.author,
            narrator=self.narrator,
            chapters=chapters,
            cover_path=cover,
            **extra,
        )

    def on_cancel(self) -> None:
        """Flag the run to stop; remove temporary output now only if no run is in flight.

        The orchestrator calls this from another thread while the encoder is
        still alive, so deleting here would race ffmpeg's writes. The run path
        removes the partial files once the subprocess has stopped.
        """
        with self._state_lock:
            self._cancelled = True
            idle = not self._running
        if idle:
            self._remove_partial_output()

    def _remove_partial_output(self) -> None:
        # Only the partial file can belong to an interrupted encode.
        from app.engines.audiobook_utils import PARTIAL_SUFFIX  # noqa: PLC0415

        path = self.output_path.with_name(self.output_path.name + PARTIAL_SUFFIX)
        try:
            path.unlink(missing_ok=True)
        except OSError:
            logger.warning("AssemblyTask %s could not remove %s", self.task_id, path, exc_info=True)
