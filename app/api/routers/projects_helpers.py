import json
import re
import logging
import time
import os
import unicodedata
import uuid
import urllib.parse
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, List

from ...db import (
    get_project,
    get_chapter,
    list_projects,
    list_chapters as db_list_chapters,
    delete_project,
)
from ...core.config import get_project_dir
from ...utils.pathing import safe_basename, find_secure_file, secure_join_flat
from ...domain.projects.service import create_project_service, ProjectService
from ...domain.projects.models import ProjectModel, ProjectSnapshotModel, ProjectBackupBundleModel
from ...domain.chapters.models import ChapterModel
from ...db.core import _db_lock, get_connection

logger = logging.getLogger(__name__)

class SqliteProjectRepository:
    """Project repository implementation using existing SQLite DB."""

    def _ensure_table(self):
        with _db_lock:
            with get_connection() as conn:
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS project_snapshots (
                        id TEXT PRIMARY KEY,
                        project_id TEXT NOT NULL,
                        label TEXT NOT NULL,
                        source_revision TEXT NOT NULL,
                        metadata_json TEXT,
                        chapter_ids TEXT,
                        artifact_hashes TEXT,
                        created_at REAL,
                        FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
                    )
                """)
                conn.commit()

    def get(self, project_id: str) -> Optional[ProjectModel]:
        p = get_project(project_id)
        if not p:
            return None
        return ProjectModel(
            id=p["id"],
            title=p["name"],
            author=p.get("author"),
            series=p.get("series"),
            cover_asset_ref=p.get("cover_image_path"),
            default_voice_id=p.get("speaker_profile_name"),
        )

    def list_all(self) -> List[ProjectModel]:
        return [
            ProjectModel(
                id=p["id"],
                title=p["name"],
                author=p.get("author"),
                series=p.get("series"),
                cover_asset_ref=p.get("cover_image_path"),
                default_voice_id=p.get("speaker_profile_name"),
            )
            for p in list_projects()
        ]

    def save(self, project: ProjectModel) -> ProjectModel:
        # Placeholder for real persistence update if needed in this slice
        return project

    def delete(self, project_id: str) -> None:
        delete_project(project_id)

    def save_snapshot(self, snapshot: ProjectSnapshotModel) -> ProjectSnapshotModel:
        self._ensure_table()
        with _db_lock:
            with get_connection() as conn:
                conn.execute("""
                    INSERT OR REPLACE INTO project_snapshots
                    (id, project_id, label, source_revision, metadata_json, chapter_ids, artifact_hashes, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    snapshot.id,
                    snapshot.project_id,
                    snapshot.label,
                    snapshot.source_revision,
                    json.dumps(snapshot.metadata_json),
                    json.dumps(snapshot.chapter_ids),
                    json.dumps(snapshot.artifact_hashes),
                    snapshot.created_at.timestamp() if snapshot.created_at else time.time()
                ))
                conn.commit()
        return snapshot

    def get_snapshot(self, project_id: str, revision_id: str) -> Optional[ProjectSnapshotModel]:
        self._ensure_table()
        with _db_lock:
            with get_connection() as conn:
                cursor = conn.execute(
                    "SELECT * FROM project_snapshots WHERE project_id = ? AND source_revision = ?",
                    (project_id, revision_id)
                )
                row = cursor.fetchone()
                if not row:
                    return None
                return ProjectSnapshotModel(
                    id=row["id"],
                    project_id=row["project_id"],
                    label=row["label"],
                    source_revision=row["source_revision"],
                    metadata_json=json.loads(row["metadata_json"]),
                    chapter_ids=json.loads(row["chapter_ids"]),
                    artifact_hashes=json.loads(row["artifact_hashes"]),
                    created_at=datetime.fromtimestamp(row["created_at"], timezone.utc) if row["created_at"] else datetime.now(timezone.utc)
                )

    def list_snapshots(self, project_id: str) -> List[ProjectSnapshotModel]:
        self._ensure_table()
        with _db_lock:
            with get_connection() as conn:
                cursor = conn.execute(
                    "SELECT * FROM project_snapshots WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,)
                )
                return [
                    ProjectSnapshotModel(
                        id=row["id"],
                        project_id=row["project_id"],
                        label=row["label"],
                        source_revision=row["source_revision"],
                        metadata_json=json.loads(row["metadata_json"]),
                        chapter_ids=json.loads(row["chapter_ids"]),
                        artifact_hashes=json.loads(row["artifact_hashes"]),
                        created_at=datetime.fromtimestamp(row["created_at"], timezone.utc) if row["created_at"] else datetime.now(timezone.utc)
                    )
                    for row in cursor.fetchall()
                ]


class SqliteChapterRepository:
    """Chapter repository implementation using existing SQLite DB."""

    def list_by_project(self, project_id: str) -> List[ChapterModel]:
        chapters = db_list_chapters(project_id)
        return [
            ChapterModel(
                id=c["id"],
                project_id=c["project_id"],
                title=c["title"],
                order_index=c.get("sort_order", 0),
                word_count=c.get("word_count", 0),
                character_count=c.get("char_count", 0),
            )
            for c in chapters
        ]

    def get(self, chapter_id: str) -> Optional[ChapterModel]:
        c = get_chapter(chapter_id)
        if not c:
            return None
        return ChapterModel(
            id=c["id"],
            project_id=c["project_id"],
            title=c["title"],
            order_index=c.get("sort_order", 0),
            word_count=c.get("word_count", 0),
            character_count=c.get("char_count", 0),
        )


def _get_project_service() -> ProjectService:
    return create_project_service(
        repository=SqliteProjectRepository(),
        chapter_repository=SqliteChapterRepository()
    )


async def _store_project_cover(project_id: str, cover):
    from ...storage.manager import get_storage_manager
    storage = get_storage_manager()
    ctx = storage.get_project_context(project_id)
    cover_dir = ctx.cover_dir

    # 1. Validate filename
    safe_cover_name = safe_basename(cover.filename)
    ext = Path(safe_cover_name).suffix.lower() or ".jpg"
    cover_filename = f"cover{ext}"
    cover_full_path = cover_dir / cover_filename

    # 2. Safety check (redundant but good practice)
    if not storage.is_safe(cover_full_path):
        raise ValueError(f"Invalid cover path for project: {project_id}")

    # 3. Perform filesystem operations
    cover_dir.mkdir(parents=True, exist_ok=True)

    # Cleanup old covers
    for entry in os.scandir(cover_dir):
        if entry.is_file() and entry.name != cover_filename:
            try:
                if storage.is_safe(entry.path):
                    os.unlink(entry.path)
            except OSError:
                pass

    content = await cover.read()
    with open(cover_full_path, "wb") as f:
        f.write(content)

    return f"/projects/{project_id}/cover/{cover_filename}"


def _create_backup_archive(bundle: ProjectBackupBundleModel, archive_path: Path) -> Path:
    """Assemble a portable ZIP archive from a backup bundle plan and return where it landed.

    The zip is written to a uniquely named temp file and linked into place without
    replacing anything: if ``archive_path`` is taken (two saves in the same second) the
    name gets a ``_2``, ``_3`` ... suffix. A crash or error never leaves a truncated
    archive under a final name.
    """
    partial_path = archive_path.with_name(f"{archive_path.name}.{uuid.uuid4().hex}.part")
    try:
        _write_backup_archive(bundle, partial_path)
        return _place_without_replacing(partial_path, archive_path)
    finally:
        partial_path.unlink(missing_ok=True)


def _place_without_replacing(partial_path: Path, wanted_path: Path) -> Path:
    for attempt in range(1, 1000):
        candidate = wanted_path if attempt == 1 else wanted_path.with_name(f"{wanted_path.stem}_{attempt}{wanted_path.suffix}")
        try:
            os.link(partial_path, candidate)  # refuses to replace an existing file
        except FileExistsError:
            continue
        except OSError:
            # No hard links on this filesystem: check just before the rename.
            if candidate.exists():
                continue
            os.replace(partial_path, candidate)
        return candidate
    raise OSError(f"No free backup name next to {wanted_path}")


def _write_backup_archive(bundle: ProjectBackupBundleModel, target_path: Path) -> None:
    from fastapi.encoders import jsonable_encoder

    # Track paths and handle collisions for the bundle metadata
    chapter_map = {}
    used_filenames = set()

    with zipfile.ZipFile(target_path, "w", zipfile.ZIP_DEFLATED) as zf:
        # 1. Project Assets (Process chapters first to build the mapping)
        project_id = bundle.project_id
        project_dir = get_project_dir(project_id)

        for idx, chapter_id in enumerate(bundle.snapshot.chapter_ids, 1):
            chapter = get_chapter(chapter_id)
            if not chapter:
                continue

            title = chapter.get("title") or f"Chapter {idx}"
            sanitized_title = _sanitize_filename(title)

            # Filename format: {order:02d}_{sanitized_title}.txt
            base_filename = f"{idx:02d}_{sanitized_title}"
            if not sanitized_title:
                base_filename = f"{idx:02d}_Chapter"

            text_filename = f"{base_filename}.txt"

            # Disambiguate if collision
            counter = 1
            while text_filename in used_filenames:
                text_filename = f"{base_filename}_{counter}.txt"
                counter += 1

            used_filenames.add(text_filename)

            # Include Chapter Text
            text_content = chapter.get("text_content", "")
            zf.writestr(f"chapters/{text_filename}", text_content.encode("utf-8"))

            chapter_info = {
                "title": title,
                "order": idx,
                "text_path": f"chapters/{text_filename}"
            }

            # Optional Chapter Audio (WAV-only)
            if bundle.export_manifest.include_audio and chapter.get("audio_file_path") and chapter.get("audio_status") == "done":
                # Find the WAV asset specifically
                raw_path = chapter["audio_file_path"]
                wav_path = raw_path
                if not raw_path.lower().endswith(".wav"):
                    # Try to find corresponding .wav if path points to .mp3 or similar
                    wav_path = str(Path(raw_path).with_suffix(".wav"))

                from app.core.config import resolve_chapter_asset_path
                audio_path = resolve_chapter_asset_path(project_id, chapter_id, "audio", filename=wav_path)
                if not audio_path:
                    audio_path = resolve_chapter_asset_path(project_id, chapter_id, "audio", filename=raw_path)

                if audio_path and audio_path.exists() and audio_path.suffix.lower() == ".wav":
                    # Rule 9: Locally visible containment proof for zf.write sink
                    import os
                    resolved_audio_path = os.path.abspath(os.path.realpath(os.fspath(audio_path)))

                    # We trust resolve_chapter_asset_path to return a safe path, but we still do a basic check
                    # against the project root for extra safety in this specific sink.
                    trusted_project_root = os.path.abspath(os.path.realpath(os.fspath(project_dir)))
                    if resolved_audio_path.startswith(trusted_project_root + os.sep):
                        audio_ext = ".wav"
                        # Safe stem pairing
                        stem_name = Path(text_filename).stem
                        zf.write(resolved_audio_path, arcname=f"chapters/{stem_name}{audio_ext}")
                        chapter_info["audio_path"] = f"chapters/{stem_name}{audio_ext}"

                        # Optional timing sidecar (Task 4/5 convention: same
                        # on-disk WAV path with suffix swapped for
                        # ".timing.json"). Rendered-before-this-feature
                        # chapters simply have no sidecar -- omit silently.
                        timing_sidecar_path = Path(resolved_audio_path).with_suffix(".timing.json")
                        if timing_sidecar_path.exists():
                            timing_arcname = f"chapters/{stem_name}.timing.json"
                            zf.write(timing_sidecar_path, arcname=timing_arcname)
                            chapter_info["timing_path"] = timing_arcname

            chapter_map[chapter_id] = chapter_info

        # Attach the resolved map to the bundle before serialization
        bundle.chapter_map = chapter_map

        # 2. Metadata files (portable JSON)
        zf.writestr("bundle.json", json.dumps(jsonable_encoder(bundle), indent=2))
        zf.writestr("manifest.json", json.dumps(jsonable_encoder(bundle.export_manifest), indent=2))
        zf.writestr("snapshot.json", json.dumps(jsonable_encoder(bundle.snapshot), indent=2))

        # 3. Cover art
        import os
        trusted_project_root = os.path.abspath(os.path.realpath(os.fspath(project_dir)))
        cover_dir_path = os.path.normpath(os.path.join(trusted_project_root, "cover"))

        if os.path.exists(cover_dir_path) and cover_dir_path.startswith(trusted_project_root + os.sep):
            for entry in os.scandir(cover_dir_path):
                if entry.is_file() and entry.name.startswith("cover"):
                    # Local containment proof for each entry
                    entry_path = os.path.abspath(entry.path)
                    if entry_path.startswith(cover_dir_path + os.sep):
                        zf.write(entry_path, arcname=f"cover{Path(entry_path).suffix}")
                        break

def _sanitize_filename(name: str) -> str:
    """Sanitize a string for use as a filesystem filename."""
    # Replace non-alphanumeric (except . - _) with underscores
    s = re.sub(r'[^a-zA-Z0-9._-]', '_', name)
    # Collapse multiple underscores
    s = re.sub(r'_+', '_', s)
    # Strip leading/trailing underscores
    return s.strip('_')


def _attachment_disposition(filename: str) -> str:
    """Content-Disposition value that survives non-Latin-1 names.

    Headers must be Latin-1, so the plain ``filename`` is an ASCII fold and the real
    name travels percent-encoded in ``filename*``.
    """
    folded = unicodedata.normalize("NFKD", filename).encode("ascii", "ignore").decode("ascii")
    fallback = re.sub(r'[^A-Za-z0-9._-]', "_", folded)
    if not fallback.strip("._"):
        suffix = Path(filename).suffix
        fallback = "backup" + (suffix if re.fullmatch(r"\.[A-Za-z0-9]{1,8}", suffix) else "")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{urllib.parse.quote(filename, safe='')}"
