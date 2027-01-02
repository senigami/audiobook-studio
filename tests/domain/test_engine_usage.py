"""Which queued work makes an engine's settings wait."""

from __future__ import annotations

import time
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.db import models
from app.db.queue import upsert_queue_row
from app.db.state import put_job
from app.domain.chapters.engine_usage import engine_has_pending_work

pytestmark = pytest.mark.usefixtures("clean_db")


def _orchestrator(*tasks):
    return patch(
        "app.orchestration.scheduler.orchestrator.create_orchestrator",
        return_value=SimpleNamespace(unfinished_tasks=lambda: list(tasks)),
    )


def _voice_job(kind: str, voice: str) -> None:
    jid = f"{kind}-1"
    put_job(models.Job(id=jid, engine=kind, kind=kind, chapter_file="", status="queued",
                       created_at=time.time(), speaker_profile=voice))
    upsert_queue_row(jid, status="queued", engine=kind, kind=kind)


def test_an_m4b_export_holds_no_engine():
    upsert_queue_row("asm-1", project_id=None, status="running", engine="audiobook", kind="assembly")

    with _orchestrator():
        assert engine_has_pending_work("alpha") is False


@pytest.mark.parametrize("kind", ["voice_test", "voice_build", "voice_ab_test"])
def test_a_voice_job_holds_only_its_own_engine(kind):
    _voice_job(kind, "Aria")

    with _orchestrator(), patch("app.db.speakers_settings.get_profile_engine", return_value="beta"):
        assert engine_has_pending_work("alpha") is False
        assert engine_has_pending_work("beta") is True


def test_a_voice_job_whose_engine_is_unknown_holds_every_engine():
    _voice_job("voice_test", "Gone")

    with _orchestrator(), patch("app.db.speakers_settings.get_profile_engine", return_value=""):
        assert engine_has_pending_work("alpha") is True


def test_a_long_tts_api_request_holds_its_engine():
    api_task = SimpleNamespace(source="api", engine_id="alpha")
    studio_task = SimpleNamespace(source="ui", engine_id="alpha")

    with _orchestrator(api_task):
        assert engine_has_pending_work("alpha") is True
        assert engine_has_pending_work("beta") is False
    with _orchestrator(studio_task):
        assert engine_has_pending_work("alpha") is False
