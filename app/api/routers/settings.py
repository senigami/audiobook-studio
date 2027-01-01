import re
from pathlib import Path

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from ...storage.manager import get_storage_manager
from ...utils.pathing import secure_join_flat
from ..utils import list_audiobooks

router = APIRouter(prefix="/api", tags=["settings"])
SAFE_AUDIOBOOK_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._ -]*$")


def _owned_file(root: Path, filename: str) -> Path | None:
    try:
        path = secure_join_flat(root, filename)
    except ValueError:
        return None
    if path == root / filename and path.is_file():
        return path
    return None


@router.get("/audiobooks")
def api_list_audiobooks():
    return JSONResponse(list_audiobooks())


@router.delete("/audiobook/{filename:path}")
def delete_audiobook(filename: str, project_id: str | None = Query(None)):
    if not SAFE_AUDIOBOOK_NAME_RE.fullmatch(filename) or not filename.lower().endswith((".m4b", ".mp3", ".zip")):
        return JSONResponse({"status": "error", "message": "Invalid filename"}, status_code=403)

    storage = get_storage_manager()
    project_ids = [project_id] if project_id else storage.list_projects()
    for candidate_id in project_ids:
        try:
            ctx = storage.get_project_context(candidate_id)
            m4b_dir = ctx.m4b_dir
        except ValueError:
            if project_id:
                return JSONResponse({"status": "error", "message": "Invalid filename"}, status_code=403)
            continue
        if ctx.root != storage.projects_dir.resolve() / candidate_id or m4b_dir != ctx.root / "m4b":
            continue

        path = _owned_file(m4b_dir, filename)
        if path is None:
            continue

        path.unlink(missing_ok=True)
        sidecar_names = [f"{filename}.description"]
        sidecar_names.extend(path.stem + ext for ext in (".jpg", ".png", ".jpeg", ".webp"))
        for sidecar_name in sidecar_names:
            sidecar = _owned_file(m4b_dir, sidecar_name)
            if sidecar is not None:
                sidecar.unlink(missing_ok=True)
        return JSONResponse({"status": "ok", "message": f"Deleted {filename}"})

    return JSONResponse({"status": "error", "message": "File not found"}, status_code=404)
