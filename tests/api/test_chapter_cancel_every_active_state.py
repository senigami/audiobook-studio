"""#592: the chapter cancel route cancels a queue row in every active state."""
import pytest
from fastapi.testclient import TestClient

from app.api.web import app
from app.db import add_to_queue, create_chapter, create_project
from app.db.core import get_connection
from app.db.state import clear_all_jobs

client = TestClient(app)


@pytest.mark.parametrize("status", ["queued", "waiting_for_resources", "preparing", "running", "finalizing"])
def test_chapter_cancel_cancels_the_row_in_each_active_state(status):
    """R1: before the fix a row preparing or finalizing stayed active after a cancel."""
    clear_all_jobs()
    pid = create_project(f"Cancel {status}")
    cid = create_chapter(pid, "C1", "T1")
    jid = add_to_queue(pid, cid)
    with get_connection() as conn:
        conn.execute("UPDATE processing_queue SET status = ? WHERE id = ?", (status, jid))
        conn.commit()

    assert client.post(f"/api/chapters/{cid}/cancel").status_code == 200

    with get_connection() as conn:
        row = conn.execute("SELECT status FROM processing_queue WHERE id = ?", (jid,)).fetchone()
    assert row["status"] == "cancelled"
