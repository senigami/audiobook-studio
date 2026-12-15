"""Age sweep for transient outputs that nothing else ever deletes.

Only two folders grow without bound: ``TRANSIENT_DIR/api`` (API synthesis
outputs) and ``TRANSIENT_DIR/voice-ab-test`` (voice-version preview renders,
one folder per job). Nothing runs at import; ``app.core.boot`` calls this.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Iterator

from app.core import config
from app.utils.pathing import contained_path

logger = logging.getLogger(__name__)

TRANSIENT_MAX_AGE_SECONDS = 7 * 24 * 3600

_API_FOLDER = "api"
_PREVIEW_FOLDER = "voice-ab-test"


def _old_regular_files(folder: str, cutoff: float) -> Iterator[os.DirEntry]:
    """Yield regular files directly inside ``folder`` older than ``cutoff``.

    ``follow_symlinks=False`` everywhere: a link is never a regular file here, so
    neither the link nor its target is touched.
    """
    try:
        with os.scandir(folder) as entries:
            for entry in entries:
                try:
                    if entry.is_file(follow_symlinks=False) and entry.stat(follow_symlinks=False).st_mtime < cutoff:
                        yield entry
                except OSError:
                    continue
    except OSError:
        return


def _delete(entry: os.DirEntry, root: str, summary: dict) -> None:
    try:
        target = str(contained_path(root, os.path.relpath(entry.path, root)))
        os.unlink(target)
        summary["deleted"] += 1
    except (OSError, ValueError):
        summary["errors"] += 1
        logger.warning("Transient sweep could not delete %s", entry.name, exc_info=True)


def sweep_transient_outputs(*, now: float | None = None) -> dict:
    """Delete transient output files older than ``TRANSIENT_MAX_AGE_SECONDS``.

    Deletes regular files directly inside ``api`` and directly inside each real
    job folder under ``voice-ab-test`` (plus loose files there). An emptied job
    folder is removed with ``rmdir``, which refuses a non-empty one. Symlinks and
    every other folder are left alone.
    """
    cutoff = (time.time() if now is None else now) - TRANSIENT_MAX_AGE_SECONDS
    summary = {"deleted": 0, "errors": 0}
    base = os.path.abspath(os.fspath(config.TRANSIENT_DIR))

    # A root that is itself a link could point at any folder, so it is never swept.
    api_root = str(contained_path(base, _API_FOLDER))
    if not os.path.islink(api_root):
        for entry in list(_old_regular_files(api_root, cutoff)):
            _delete(entry, api_root, summary)

    preview_root = str(contained_path(base, _PREVIEW_FOLDER))
    if os.path.islink(preview_root):
        return summary
    for entry in list(_old_regular_files(preview_root, cutoff)):
        _delete(entry, preview_root, summary)
    try:
        with os.scandir(preview_root) as jobs:
            job_dirs = [e.path for e in jobs if e.is_dir(follow_symlinks=False)]
    except OSError:
        job_dirs = []
    for job_dir in job_dirs:
        job_path = str(contained_path(preview_root, os.path.basename(job_dir)))
        for entry in list(_old_regular_files(job_path, cutoff)):
            _delete(entry, preview_root, summary)
        try:
            os.rmdir(job_path)
        except OSError:
            pass

    if summary["deleted"]:
        logger.info("Transient sweep removed %d old file(s).", summary["deleted"])
    return summary
