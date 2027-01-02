"""GET /engines/{id}/usage: an engine that declares ``account_usage`` reports its allowance, validated."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from unittest.mock import patch

import pytest

from studio_plugin_sdk import AccountUsage, StudioTTSEngine
from tests.tts_server.test_server_concurrency import _make_verified_plugin

SECRET = "sk_server_secret_value"


class _UsageEngine:
    def __init__(self, result=None, raises=None):
        self.result = result
        self.raises = raises
        self.settings_seen = None

    def account_usage(self, settings):
        self.settings_seen = settings
        if self.raises:
            raise self.raises
        return self.result


def _get(tmp_path: Path, engine, *, features=("account_usage",), settings=None):
    from app.tts_server.server import app
    from httpx import ASGITransport, AsyncClient

    plugin = _make_verified_plugin("cloudy", engine, tmp_path / "tts_cloudy")
    plugin.manifest = {"engine_id": "cloudy", "behavior": {"features": list(features)}}

    async def _run():
        with patch("app.tts_server.server._plugins", [plugin]), \
             patch("app.tts_server.account_usage.load_settings", return_value=settings or {}):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as client:
                return await client.get("/engines/cloudy/usage")

    return asyncio.run(_run())


def test_a_declaring_engine_reports_its_usage_with_its_own_settings(tmp_path):
    engine = _UsageEngine(result=AccountUsage(used=2500, limit=10000, resets_at=1_800_000_000, plan="creator", fetched_at=1_799_000_000))

    resp = _get(tmp_path, engine, settings={"api_key": SECRET})

    assert resp.status_code == 200
    assert resp.json() == {
        "engine_id": "cloudy",
        "usage": {
            "version": 1, "used": 2500, "limit": 10000, "unit": "characters",
            "resets_at": 1_800_000_000.0, "period_starts_at": None, "plan": "creator", "fetched_at": 1_799_000_000.0,
        },
    }
    assert engine.settings_seen == {"api_key": SECRET}


def test_a_plain_dict_answer_loses_its_unknown_fields_and_markup(tmp_path):
    engine = _UsageEngine(result={
        "used": 5, "limit": None, "unit": "credits", "plan": "<b>Pro</b> " + "x" * 80,
        "api_key": SECRET, "html": "<script>alert(1)</script>",
    })

    usage = _get(tmp_path, engine).json()["usage"]

    assert set(usage) == {"version", "used", "limit", "unit", "resets_at", "period_starts_at", "plan", "fetched_at"}
    assert usage["limit"] is None and usage["unit"] == "credits"
    assert "<" not in usage["plan"] and len(usage["plan"]) <= 40
    assert usage["fetched_at"] > 0


@pytest.mark.parametrize("bad", [
    {"used": -1, "limit": 10},
    {"used": 1, "limit": -10},
    {"used": "12", "limit": 10},
    {"used": True, "limit": 10},
    {"used": float("nan"), "limit": 10},
    {"used": 1, "limit": 10, "unit": "<img src=x>"},
    {"used": 1, "limit": 10, "unit": "x" * 30},
    {"used": 1, "limit": 10, "version": 2},
    "2500 of 10000",
])
def test_an_answer_that_is_not_usage_is_a_quiet_failure(tmp_path, bad):
    resp = _get(tmp_path, _UsageEngine(result=bad))

    assert resp.status_code == 502
    assert resp.json()["detail"]["code"] == "usage_unavailable"


def test_a_reset_time_that_is_not_a_real_date_is_dropped(tmp_path):
    usage = _get(tmp_path, _UsageEngine(result={"used": 1, "limit": 2, "resets_at": "soon"})).json()["usage"]

    assert usage["resets_at"] is None


def test_an_engine_with_nothing_to_report_answers_null(tmp_path):
    resp = _get(tmp_path, _UsageEngine(result=None))

    assert resp.status_code == 200
    assert resp.json() == {"engine_id": "cloudy", "usage": None}


def test_an_engine_without_the_feature_gets_a_404_and_is_never_asked(tmp_path):
    engine = _UsageEngine(result={"used": 1, "limit": 2})

    resp = _get(tmp_path, engine, features=("stock_voices",))

    assert resp.status_code == 404
    assert engine.settings_seen is None


def test_a_failing_engine_gives_a_fixed_message_and_logs_the_detail(tmp_path, caplog):
    engine = _UsageEngine(raises=RuntimeError(f"vendor said no for {SECRET}"))

    with caplog.at_level(logging.ERROR, logger="app.tts_server"):
        resp = _get(tmp_path, engine, settings={"api_key": SECRET})

    assert resp.status_code == 502
    detail = resp.json()["detail"]
    assert detail["code"] == "usage_unavailable"
    assert SECRET not in resp.text and "vendor" not in resp.text and "Traceback" not in resp.text
    assert any(detail["correlation_id"] in r.getMessage() for r in caplog.records)


def test_the_sdk_default_is_no_answer():
    assert StudioTTSEngine.account_usage(object(), {}) is None


def test_the_loader_checks_the_account_usage_signature():
    from app.tts_server.plugin_loader import PluginLoadError, _validate_engine_signatures

    class _Base(StudioTTSEngine):
        def info(self): return {}
        def check_env(self): return True, "OK"
        def check_request(self, req): return True, "OK"
        def synthesize(self, req): return None
        def settings_schema(self): return {}

    class _Wrong(_Base):
        def account_usage(self): return None

    with pytest.raises(PluginLoadError):
        _validate_engine_signatures(_Wrong, "_Wrong", "tts_wrong")
    _validate_engine_signatures(_Base, "_Base", "tts_base")


@pytest.mark.parametrize("start, reset, kept", [
    (1_797_000_000, 1_800_000_000, 1_797_000_000.0),
    (1_801_000_000, 1_800_000_000, None),  # starts after it ends
    (1_800_000_000, 1_800_000_000, None),
    (1_797_000_000, None, None),  # no end, so no period
    ("soon", 1_800_000_000, None),
])
def test_a_period_start_is_passed_on_only_when_it_precedes_the_reset(tmp_path, start, reset, kept):
    engine = _UsageEngine(result=AccountUsage(used=1, limit=10, resets_at=reset, period_starts_at=start))

    assert _get(tmp_path, engine).json()["usage"]["period_starts_at"] == kept


def test_a_failed_lookup_never_logs_the_engines_text_or_a_traceback(tmp_path, caplog):
    class VendorError(RuntimeError):
        response = type("Response", (), {"status_code": 401})()

    with caplog.at_level(logging.DEBUG):
        resp = _get(tmp_path, _UsageEngine(raises=VendorError(f"bad key {SECRET}")))

    assert resp.status_code == 502
    assert SECRET not in caplog.text and "Traceback" not in caplog.text
    logged = next(r.getMessage() for r in caplog.records if resp.json()["detail"]["correlation_id"] in r.getMessage())
    assert "VendorError" in logged and "401" in logged
