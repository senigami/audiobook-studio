"""Read a JSON request body, refusing any other content type."""
from fastapi import HTTPException, Request


async def read_json_body(request: Request) -> dict:
    """Return the parsed JSON object; 415 unless the Content-Type is application/json.

    A cross-site form post can only send form content types, so requiring JSON
    keeps it away from routes that parse the body by hand.
    """
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type != "application/json":
        raise HTTPException(status_code=415, detail="Content-Type must be application/json.")
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid JSON body.") from None
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Body must be a JSON object.")
    return body
