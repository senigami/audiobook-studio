"""Routes for book templates."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ...domain.projects import templates
from .json_body import read_json_body

router = APIRouter(prefix="/api", tags=["templates"])


def _error(message: str, status: int) -> JSONResponse:
    return JSONResponse({"status": "error", "message": message}, status_code=status)


@router.get("/templates")
def api_list_templates():
    return JSONResponse({"version": templates.TEMPLATE_VERSION, "templates": templates.list_templates()})


@router.post("/projects/{project_id}/template")
async def api_save_template(project_id: str, request: Request):
    body = await read_json_body(request)
    try:
        summary = templates.save_template_from_project(project_id, body.get("name"))
    except LookupError as exc:
        return _error(str(exc), 404)
    except templates.TemplateError as exc:
        return _error(str(exc), 400)
    return JSONResponse({"status": "ok", "template": summary})


@router.delete("/templates/{template_id}")
def api_delete_template(template_id: str):
    try:
        deleted = templates.delete_template(template_id)
    except ValueError as exc:
        return _error(str(exc), 400)
    if not deleted:
        return _error("Template not found", 404)
    return JSONResponse({"status": "ok"})


@router.post("/templates/{template_id}/projects")
async def api_create_project_from_template(template_id: str, request: Request):
    body = await read_json_body(request)
    position = body.get("series_position")
    if position is not None and (isinstance(position, bool) or not isinstance(position, int)):
        return _error("Invalid series position", 400)
    try:
        project_id = templates.create_project_from_template(
            template_id,
            body.get("name"),
            series=body.get("series") if isinstance(body.get("series"), str) else None,
            author=body.get("author") if isinstance(body.get("author"), str) else None,
            series_position=position,
        )
    except LookupError as exc:
        return _error(str(exc), 404)
    except ValueError as exc:
        return _error(str(exc), 400)
    return JSONResponse({"status": "ok", "project_id": project_id})
