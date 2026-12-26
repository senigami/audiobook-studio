"""Where XTTS keeps its files: everything lives under ``STUDIO_PLUGIN_DATA_DIR``.

Stdlib only, because ``xtts_inference.py`` runs inside the separate XTTS
environment (``~/xtts-env``) and cannot import Studio or the SDK.

Layout under ``plugin_data/xtts/``::

    latent_cache/   speaker latents for reference audio with no voice profile
    models/tts/     coqui's model store (``TTS_HOME`` points at ``models/``)

Removing the plugin data folder removes the model and the cache with it.
"""
from __future__ import annotations

import errno
import contextlib
import logging
import os
import shutil
import sys

try:
    import fcntl
except ImportError:  # Windows: no lock, same behavior as before
    fcntl = None  # type: ignore[assignment]
from pathlib import Path
from typing import Mapping, MutableMapping

logger = logging.getLogger(__name__)

PLUGIN_DATA_ENV = "STUDIO_PLUGIN_DATA_DIR"
MODEL_FOLDER_NAME = "tts_models--multilingual--multi-dataset--xtts_v2"

# Files coqui 0.27.5 downloads for xtts_v2 (TTS/.models.json) that its loader and
# download check need; hash.md5 is required because without it coqui downloads
# again (manage.py). A folder missing any of them is not a model.
REQUIRED_MODEL_FILES = ("config.json", "model.pth", "vocab.json", "hash.md5")

_TEMP_PREFIX = ".moving-"


def plugin_data_dir(environ: Mapping[str, str] | None = None) -> Path | None:
    value = (environ if environ is not None else os.environ).get(PLUGIN_DATA_ENV)
    return Path(value) if value else None


def latent_cache_dir(environ: Mapping[str, str] | None = None) -> Path | None:
    """``$STUDIO_PLUGIN_DATA_DIR/latent_cache``, or None when the variable is unset."""
    base = plugin_data_dir(environ)
    return base / "latent_cache" if base else None


def models_home(environ: Mapping[str, str] | None = None) -> Path | None:
    """The ``TTS_HOME`` value: ``$STUDIO_PLUGIN_DATA_DIR/models``."""
    base = plugin_data_dir(environ)
    return base / "models" if base else None


def coqui_user_data_dir(environ: Mapping[str, str], platform: str | None = None, home: Path | None = None) -> Path:
    """Mirror coqui's ``get_user_data_dir("tts")`` without importing coqui.

    ``TTS_HOME``, then ``XDG_DATA_HOME``, then the platform default
    (``~/Library/Application Support`` on macOS, ``%LOCALAPPDATA%`` on
    Windows, ``~/.local/share`` elsewhere), plus ``tts``.
    """
    platform = platform or sys.platform
    home = home or Path.home()
    if environ.get("TTS_HOME") is not None:  # coqui treats an empty value as set
        root = Path(environ["TTS_HOME"]).expanduser().resolve(strict=False)
    elif environ.get("XDG_DATA_HOME") is not None:
        root = Path(environ["XDG_DATA_HOME"]).expanduser().resolve(strict=False)
    elif platform == "win32":
        root = Path(environ.get("LOCALAPPDATA") or home / "AppData" / "Local")
    elif platform == "darwin":
        root = home / "Library" / "Application Support"
    else:
        root = home / ".local" / "share"
    return root / "tts"


def model_is_valid(folder: Path) -> bool:
    """True when every file coqui expects is present and non-empty."""
    try:
        return folder.is_dir() and all(
            (folder / name).is_file() and (folder / name).stat().st_size > 0
            for name in REQUIRED_MODEL_FILES
        )
    except OSError:
        return False


def _same_volume_move(src: Path, dest: Path) -> bool:
    """Atomic rename; False when the two sit on different volumes."""
    try:
        os.rename(src, dest)
        return True
    except OSError as exc:
        if exc.errno == errno.EXDEV:
            return False
        raise


@contextlib.contextmanager
def _move_lock(folder: Path):
    """Exclusive lock on ``folder/.move.lock`` so a second process waits for the first."""
    if fcntl is None:
        yield
        return
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / ".move.lock", "a+") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def migrate_legacy_model(new_tts_dir: Path, legacy_tts_dir: Path) -> str:
    """Move the old XTTS model in once; see ``_migrate``. Takes a lock only when there is a move to make.

    A second process (two warm workers starting together) waits for the first,
    then finds the model present and does nothing, so one process never clears
    the other's in-progress copy.
    """
    if not (legacy_tts_dir / MODEL_FOLDER_NAME).is_dir():
        return "present" if model_is_valid(new_tts_dir / MODEL_FOLDER_NAME) else "no_legacy"
    try:
        with _move_lock(new_tts_dir):
            return _migrate(new_tts_dir, legacy_tts_dir)
    except Exception as exc:  # never block startup
        logger.warning("Could not move the XTTS model into plugin data (%s); coqui will download it.", exc)
        return "failed"


def _migrate(
    new_tts_dir: Path,
    legacy_tts_dir: Path,
) -> str:
    """Move coqui's old XTTS v2 download into ``new_tts_dir`` once.

    Only the one ``MODEL_FOLDER_NAME`` folder moves; other models in the old
    folder are never touched. Returns a short status word for logs and tests:
    ``present`` (already in the new place), ``no_legacy``, ``legacy_invalid``,
    ``moved``, ``blocked`` (new place holds something invalid) or ``failed``.

    Interruption safety: a same-volume move is one atomic rename. A
    cross-volume move copies into a temp name inside the new folder, renames
    it into place only after the copy validates, and deletes the old copy last.
    The model counts as present only when ``model_is_valid`` says so. Nothing
    is deleted when the copy fails (only our own partial temp folder goes).
    """
    dest = new_tts_dir / MODEL_FOLDER_NAME
    src = legacy_tts_dir / MODEL_FOLDER_NAME
    try:
        if model_is_valid(dest):
            return "present"
        try:
            same = src.resolve() == dest.resolve()
        except OSError:
            same = False
        if same:
            return "no_legacy"
        if not src.is_dir():
            return "no_legacy"
        if not model_is_valid(src):
            logger.warning("Old XTTS model at %s is incomplete; leaving it and letting coqui download.", src)
            return "legacy_invalid"
        if dest.exists():
            logger.warning("%s exists but is incomplete; not overwriting it.", dest)
            return "blocked"
        new_tts_dir.mkdir(parents=True, exist_ok=True)
        # Leftovers of an interrupted copy are ours: safe to clear.
        for stale in new_tts_dir.glob(_TEMP_PREFIX + "*"):
            shutil.rmtree(stale, ignore_errors=True)
        if _same_volume_move(src, dest):
            return "moved"
        tmp = new_tts_dir / f"{_TEMP_PREFIX}{MODEL_FOLDER_NAME}-{os.getpid()}"
        try:
            shutil.copytree(src, tmp)
            if not model_is_valid(tmp):
                raise OSError("copied model failed validation")
            os.replace(tmp, dest)
        except Exception:
            shutil.rmtree(tmp, ignore_errors=True)
            raise
        try:
            shutil.rmtree(src)
        except OSError as exc:
            logger.warning("Moved the XTTS model but could not remove the old copy %s: %s", src, exc)
        return "moved"
    except Exception as exc:  # never block startup: coqui downloads as usual
        logger.warning("Could not move the XTTS model into plugin data (%s); coqui will download it.", exc)
        return "failed"


def prepare_model_home(environ: MutableMapping[str, str] | None = None) -> str | None:
    """Point coqui at plugin data and move an old download in. Call before ``import TTS``.

    Returns the migration status, or None when ``STUDIO_PLUGIN_DATA_DIR`` is
    unset (coqui then keeps its own default; nothing moves).
    """
    env = environ if environ is not None else os.environ
    home = models_home(env)
    if home is None:
        return None
    legacy = coqui_user_data_dir(env)  # computed before TTS_HOME is overridden
    env["TTS_HOME"] = str(home)
    return migrate_legacy_model(home / "tts", legacy)
