"""Save-time refusal of unsafe parallel-render caps, on both write paths (#251)."""
from __future__ import annotations

import logging
import re

import pytest

from app.db.state import get_settings, update_settings

MAC = {
    "cpu_pct": 5.0,
    "ram_used_gb": 11720 / 1024,
    "ram_total_gb": 24576 / 1024,
    "ram_available_gb": 10934 / 1024,
    "vram_used_gb": None,
    "vram_total_gb": None,
}
AMPLE = {**MAC, "ram_total_gb": 131072 / 1024, "ram_available_gb": 120000 / 1024}
LOW = {**MAC, "ram_available_gb": 3000 / 1024}
UNMEASURABLE = {**MAC, "ram_available_gb": None}

REFUSAL_MESSAGE_AT_1 = (
    "Your change was not saved. This computer can render at most 2 at once right now. "
    "Lower the number, or close other apps and try again."
)
INVALID_CAP_MESSAGE = (
    "Your change was not saved because the value was not a whole number. "
    "Enter a whole number, such as 1 or 2."
)


@pytest.fixture
def machine(monkeypatch, clean_db, tmp_path):
    """Patch the memory sampler (a boundary). Set machine['sample'] to change the machine."""
    from app.db import state as state_module

    # A private state file, so the cap this fixture saves cannot outlive the test.
    monkeypatch.setattr(state_module, "STATE_FILE", tmp_path / "state.json")
    from app.orchestration.scheduler import cap_default

    state = {"sample": MAC}
    monkeypatch.setattr("app.api.routers.cap_guard.sample_resources", lambda: dict(state["sample"]))
    # Admission (and the effective cap GET reports) samples through cap_default; same machine.
    monkeypatch.setattr(cap_default, "_default_sampler", lambda: dict(state["sample"]))
    monkeypatch.setattr(cap_default, "_cache", {})
    update_settings({"tts_parallel_cap": 2, "tts_engine_caps": {}, "safe_mode": False})
    return state


def _xtts_violation(setting, requested, basis="memory", safe_maximum=1, hard_maximum=2):
    return {"setting": setting, "engine": "xtts", "requested": requested,
            "safe_maximum": safe_maximum, "hard_maximum": hard_maximum, "basis": basis}


@pytest.mark.parametrize("requested", [3, 4])
def test_post_global_above_hard_max_is_refused_and_saves_nothing(client, machine, requested, caplog):
    with caplog.at_level(logging.WARNING):
        resp = client.post("/api/settings", json={"tts_parallel_cap": requested})
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert detail["code"] == "parallel_cap_unsafe"
    assert detail["message"] == REFUSAL_MESSAGE_AT_1
    assert detail["violations"] == [_xtts_violation("tts_parallel_cap", requested)]
    assert re.fullmatch(r"[0-9a-f]{12}", detail["correlation_id"])
    assert sum(detail["correlation_id"] in r.getMessage() for r in caplog.records) == 1
    assert get_settings()["tts_parallel_cap"] == 2


def test_refusal_is_atomic_an_unrelated_field_in_the_same_post_is_not_applied(client, machine):
    resp = client.post("/api/settings", json={"tts_parallel_cap": 4, "safe_mode": True})
    assert resp.status_code == 422
    assert get_settings()["safe_mode"] is False
    assert get_settings()["tts_parallel_cap"] == 2


def test_post_engine_override_above_hard_max_is_refused(client, machine):
    resp = client.post("/api/settings", json={"tts_engine_caps": {"xtts": 4}})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_engine_caps", 4)]
    assert get_settings()["tts_engine_caps"] == {}


def test_string_value_cannot_escape_the_check(client, machine):
    resp = client.post("/api/settings", json={"tts_engine_caps": {"xtts": "8"}})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_engine_caps", 8)]


def test_put_concurrency_is_guarded_too_no_bypass(client, machine):
    resp = client.put("/api/engines/xtts/concurrency", json={"cap": 4})
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert detail["code"] == "parallel_cap_unsafe"
    assert detail["violations"] == [_xtts_violation("tts_engine_caps", 4)]
    assert get_settings()["tts_engine_caps"] == {}


def test_put_concurrency_cap_1_is_always_allowed(client, machine):
    resp = client.put("/api/engines/xtts/concurrency", json={"cap": 1})
    assert resp.status_code == 200
    assert get_settings()["tts_engine_caps"] == {"xtts": 1}


def test_cap_1_and_unrelated_saves_never_lock_the_user_out_when_memory_is_tight(client, machine):
    machine["sample"] = LOW
    assert client.post("/api/settings", json={"tts_parallel_cap": 1}).status_code == 200
    assert client.post("/api/settings", json={"tts_engine_caps": {"xtts": 1}}).status_code == 200
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 1}).status_code == 200
    # Effective cap is already above the safe maximum; an unrelated save must still work.
    update_settings({"tts_parallel_cap": 2, "tts_engine_caps": {}})
    assert client.post("/api/settings", json={"safe_mode": True}).status_code == 200
    assert client.post("/api/settings", json={"tts_parallel_cap": 2}).status_code == 200


def test_every_registered_engine_is_checked_even_when_disabled(client, machine):
    update_settings({"enabled_plugins": {"xtts": False, "voxtral": True}})
    resp = client.post("/api/settings", json={"tts_parallel_cap": 8})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 8)]


def test_removing_an_override_that_re_exposes_the_global_is_refused(client, machine):
    machine["sample"] = AMPLE
    assert client.post("/api/settings", json={"tts_parallel_cap": 8}).status_code == 200
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 1}).status_code == 200
    machine["sample"] = MAC
    resp = client.put("/api/engines/xtts/concurrency", json={"cap": None})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 8)]
    assert get_settings()["tts_engine_caps"] == {"xtts": 1}


def test_lowering_is_allowed_when_memory_is_tighter_than_the_saved_value(client, machine):
    machine["sample"] = AMPLE
    assert client.post("/api/settings", json={"tts_parallel_cap": 4}).status_code == 200
    machine["sample"] = MAC
    resp = client.post("/api/settings", json={"tts_parallel_cap": 2})
    assert resp.status_code == 200
    assert get_settings()["tts_parallel_cap"] == 2


def test_unmeasurable_memory_refuses_a_raise_and_allows_1(client, machine):
    machine["sample"] = UNMEASURABLE
    resp = client.post("/api/settings", json={"tts_parallel_cap": 3})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 3, basis="unmeasurable", hard_maximum=1)]
    assert client.post("/api/settings", json={"tts_parallel_cap": 1}).status_code == 200


def test_voxtral_override_of_1_is_allowed(client, machine):
    assert client.post("/api/settings", json={"tts_engine_caps": {"voxtral": 1}}).status_code == 200


def _no_engines_known(monkeypatch):
    monkeypatch.setattr("app.engines.registry.load_engine_registry", lambda: {})
    monkeypatch.setattr("app.orchestration.scheduler.cap_limits.local_engine_ids", lambda: [])


def test_raising_with_no_engine_information_fails_closed_with_503(client, machine, monkeypatch):
    _no_engines_known(monkeypatch)
    resp = client.post("/api/settings", json={"tts_parallel_cap": 3})
    assert resp.status_code == 503
    assert get_settings()["tts_parallel_cap"] == 2
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 4}).status_code == 503
    assert get_settings()["tts_engine_caps"] == {}


def test_lowering_works_when_the_server_registry_is_empty(client, machine, monkeypatch):
    update_settings({"tts_parallel_cap": 4})
    monkeypatch.setattr("app.engines.registry.load_engine_registry", lambda: {})
    assert client.post("/api/settings", json={"tts_parallel_cap": 1}).status_code == 200
    assert get_settings()["tts_parallel_cap"] == 1
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 1}).status_code == 200


def test_lowering_works_even_when_no_engine_is_known_at_all(client, machine, monkeypatch):
    update_settings({"tts_parallel_cap": 4})
    _no_engines_known(monkeypatch)
    assert client.post("/api/settings", json={"tts_parallel_cap": 1}).status_code == 200
    assert get_settings()["tts_parallel_cap"] == 1
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 1}).status_code == 200
    assert client.post("/api/settings", json={"safe_mode": True}).status_code == 200


def test_a_plugin_on_disk_but_missing_from_the_server_registry_is_still_checked(client, machine, monkeypatch):
    monkeypatch.setattr("app.engines.registry.load_engine_registry", lambda: {"voxtral": object()})
    put = client.put("/api/engines/xtts/concurrency", json={"cap": 8})
    assert put.status_code == 422
    assert put.json()["detail"]["violations"] == [_xtts_violation("tts_engine_caps", 8)]
    post = client.post("/api/settings", json={"tts_parallel_cap": 8})
    assert post.status_code == 422
    assert get_settings()["tts_engine_caps"] == {}
    assert get_settings()["tts_parallel_cap"] == 2


def test_concurrent_safe_saves_cannot_combine_into_an_unsafe_cap(client, machine, monkeypatch):
    import threading

    from app.api.routers import cap_guard
    from app.orchestration.scheduler.cap_settings import get_engine_caps, resolve_effective_cap

    sample = {**MAC, "ram_available_gb": 16000 / 1024}  # XTTS safe maximum is 2, hard maximum is 4
    update_settings({"tts_parallel_cap": 2, "tts_engine_caps": {"xtts": 1}})
    # The first writer pauses inside its safety check until the second writer is provably
    # contending: either it queued on the cap lock (serialized) or it reached its own check
    # (nothing serialized them). No wall-clock wait in the passing case.
    both_in_flight = threading.Event()
    real_lock = cap_guard.cap_write_lock
    state = {"entered": 0, "checkers": set()}
    first_check_done = []

    class _CountingLock:
        def __enter__(self):
            state["entered"] += 1
            if state["entered"] >= 2:
                both_in_flight.set()
            return real_lock.__enter__()

        def __exit__(self, *exc):
            return real_lock.__exit__(*exc)

    def sampler():
        state["checkers"].add(threading.get_ident())
        if len(state["checkers"]) >= 2:
            both_in_flight.set()
        if not first_check_done:
            first_check_done.append(True)
            both_in_flight.wait(timeout=30)  # hang guard only
        return dict(sample)

    monkeypatch.setattr(cap_guard, "cap_write_lock", _CountingLock())
    monkeypatch.setattr(cap_guard, "sample_resources", sampler)
    results = {}
    threads = [
        threading.Thread(target=lambda: results.update(a=client.post("/api/settings", json={"tts_parallel_cap": 8}))),
        threading.Thread(target=lambda: results.update(b=client.put("/api/engines/xtts/concurrency", json={"cap": None}))),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert {results["a"].status_code, results["b"].status_code} == {200, 422}
    stored = get_settings()
    assert resolve_effective_cap(engine_id="xtts", manifest_max=8, settings=stored) <= 4
    assert get_engine_caps(stored) in ({"xtts": 1}, {})


def test_get_concurrency_reports_safe_maxima_matching_the_refusal(client, machine):
    body = client.get("/api/engines/concurrency").json()
    by_id = {e["engine_id"]: e for e in body["engines"]}
    assert by_id["xtts"]["safe_max"] == 1
    assert by_id["voxtral"]["safe_max"] == 1
    assert by_id["xtts"]["hard_max"] == 2
    assert by_id["voxtral"]["hard_max"] == 1
    assert body["global_safe_max"] == 1
    assert body["global_hard_max"] == 2
    assert body["memory_measurable"] is True
    refusal = client.post("/api/settings", json={"tts_parallel_cap": 3}).json()["detail"]
    assert refusal["violations"][0]["safe_maximum"] == by_id["xtts"]["safe_max"]
    assert refusal["violations"][0]["hard_maximum"] == by_id["xtts"]["hard_max"]


def test_get_concurrency_on_a_big_machine_and_with_unmeasurable_memory(client, machine):
    machine["sample"] = AMPLE
    big = client.get("/api/engines/concurrency").json()
    assert {e["engine_id"]: e["safe_max"] for e in big["engines"]}["xtts"] == 8
    assert big["global_safe_max"] == 8
    assert {e["engine_id"]: e["hard_max"] for e in big["engines"]}["xtts"] == 8
    machine["sample"] = UNMEASURABLE
    unknown = client.get("/api/engines/concurrency").json()
    assert unknown["memory_measurable"] is False
    assert {e["engine_id"]: e["safe_max"] for e in unknown["engines"]}["xtts"] == 1
    assert {e["engine_id"]: e["hard_max"] for e in unknown["engines"]}["xtts"] == 1


@pytest.mark.parametrize(
    "payload",
    [
        {"tts_parallel_cap": "abc"},
        {"tts_parallel_cap": {"n": 2}},
        {"tts_engine_caps": {"xtts": "abc"}},
        {"tts_parallel_cap": "abc", "safe_mode": True},
    ],
)
def test_non_numeric_cap_is_refused_with_invalid_cap_and_saves_nothing(client, machine, payload, caplog):
    with caplog.at_level(logging.WARNING):
        resp = client.post("/api/settings", json=payload)
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert set(detail) == {"code", "message", "correlation_id"}
    assert detail["code"] == "invalid_cap"
    assert detail["message"] == INVALID_CAP_MESSAGE
    assert re.fullmatch(r"[0-9a-f]{12}", detail["correlation_id"])
    # The random hex correlation id can itself contain "abc"; check the rest of the body.
    assert "abc" not in resp.text.replace(detail["correlation_id"], "")
    assert sum(detail["correlation_id"] in r.getMessage() for r in caplog.records) == 1
    stored = get_settings()
    assert stored["tts_parallel_cap"] == 2
    assert stored["tts_engine_caps"] == {}
    assert stored["safe_mode"] is False


@pytest.mark.parametrize(
    "raw_body",
    [
        b'{"tts_parallel_cap": Infinity}',
        b'{"tts_parallel_cap": 1e400}',
        b'{"safe_mode": true, "tts_engine_caps": {"xtts": Infinity}}',
        b'{"safe_mode": true, "tts_engine_caps": {"xtts": 1e400}}',
    ],
)
def test_overflowing_cap_is_refused_with_invalid_cap_and_saves_nothing(client, machine, raw_body):
    resp = client.post("/api/settings", content=raw_body, headers={"content-type": "application/json"})
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "invalid_cap"
    assert get_settings()["safe_mode"] is False
    assert get_settings()["tts_parallel_cap"] == 2


def test_null_engine_cap_clears_that_override_as_before(client, machine):
    from app.orchestration.scheduler.cap_settings import get_engine_caps

    machine["sample"] = AMPLE
    update_settings({"tts_engine_caps": {"xtts": 1}})
    resp = client.post("/api/settings", json={"tts_engine_caps": {"xtts": None}})
    assert resp.status_code == 200
    assert get_engine_caps(get_settings()) == {}


def test_null_global_cap_clears_the_stored_key_and_the_page_reports_automatic(client, machine, monkeypatch):
    monkeypatch.delenv("TTS_PARALLEL_CAP", raising=False)
    assert client.get("/api/engines/concurrency").json()["global_cap_is_auto"] is False
    resp = client.post("/api/settings", json={"tts_parallel_cap": None})
    assert resp.status_code == 200
    assert "tts_parallel_cap" not in get_settings()
    assert "tts_parallel_cap" not in resp.json()["settings"]
    assert client.get("/api/engines/concurrency").json()["global_cap_is_auto"] is True


def test_null_global_cap_alongside_other_fields_saves_them(client, machine, monkeypatch):
    monkeypatch.delenv("TTS_PARALLEL_CAP", raising=False)
    assert client.post("/api/settings", json={"tts_parallel_cap": None, "safe_mode": True}).status_code == 200
    assert "tts_parallel_cap" not in get_settings()
    assert get_settings()["safe_mode"] is True


def test_clearing_to_automatic_is_allowed_when_automatic_is_not_a_raise(client, machine, monkeypatch):
    monkeypatch.delenv("TTS_PARALLEL_CAP", raising=False)
    machine["sample"] = LOW
    update_settings({"tts_parallel_cap": 1})
    assert client.post("/api/settings", json={"tts_parallel_cap": None}).status_code == 200
    assert "tts_parallel_cap" not in get_settings()


def test_clearing_to_automatic_is_refused_when_what_it_falls_back_to_is_unsafe(client, machine, monkeypatch):
    monkeypatch.setenv("TTS_PARALLEL_CAP", "8")
    update_settings({"tts_parallel_cap": 1})
    resp = client.post("/api/settings", json={"tts_parallel_cap": None})
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "parallel_cap_unsafe"
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 8)]
    assert get_settings()["tts_parallel_cap"] == 1


def test_a_global_raise_is_checked_against_every_engine_not_only_those_named(client, machine):
    # voxtral (named, safe at 1) is not the engine that goes unsafe; xtts inherits the new global.
    update_settings({"tts_engine_caps": {"voxtral": 1}})
    for body in (
        {"tts_parallel_cap": 4},
        {"tts_parallel_cap": 4, "tts_engine_caps": {"voxtral": 1}},
    ):
        resp = client.post("/api/settings", json=body)
        assert resp.status_code == 422
        assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 4)]
    assert get_settings()["tts_parallel_cap"] == 2


def test_an_unexpected_failure_inside_the_guard_never_results_in_a_save(client, machine, monkeypatch):
    def broken_sampler():
        raise RuntimeError("sampler exploded")

    monkeypatch.setattr("app.api.routers.cap_guard.sample_resources", broken_sampler)
    try:
        resp = client.post("/api/settings", json={"tts_parallel_cap": 3, "safe_mode": True})
        assert resp.status_code >= 500
    except RuntimeError:
        pass  # the test client re-raises server errors; either way nothing may be saved
    assert get_settings()["tts_parallel_cap"] == 2
    assert get_settings()["safe_mode"] is False


def test_null_engine_cap_clears_to_no_overrides_even_with_an_env_override(client, machine, monkeypatch):
    """#387 F5: an emptied stored map means no overrides; TTS_ENGINE_CAPS no longer comes back."""
    monkeypatch.setenv("TTS_ENGINE_CAPS", '{"xtts": 8}')
    update_settings({"tts_parallel_cap": 1, "tts_engine_caps": {"xtts": 1}})
    resp = client.post("/api/settings", json={"tts_engine_caps": {"xtts": None}})
    assert resp.status_code == 200
    assert get_settings()["tts_engine_caps"] == {}
    xtts = {e["engine_id"]: e for e in client.get("/api/engines/concurrency").json()["engines"]}["xtts"]
    assert xtts["effective_cap"] == 1


def test_put_null_cap_clears_to_the_global_cap_even_with_an_env_override(client, machine, monkeypatch):
    monkeypatch.setenv("TTS_ENGINE_CAPS", '{"xtts": 8}')
    update_settings({"tts_parallel_cap": 1, "tts_engine_caps": {"xtts": 1}})
    resp = client.put("/api/engines/xtts/concurrency", json={"cap": None})
    assert resp.status_code == 200
    assert resp.json()["effective_cap"] == 1
    assert get_settings()["tts_engine_caps"] == {}


def test_a_stray_plugin_folder_is_not_a_checked_phantom_engine(machine, monkeypatch, tmp_path):
    from app.orchestration.scheduler import cap_limits

    for name in ("tts_alpha", "tts_alpha_old", "tts_Bad", "notaplugin"):
        (tmp_path / name).mkdir()
        (tmp_path / name / "manifest.json").write_text("{}", encoding="utf-8")
    (tmp_path / "tts_nomanifest").mkdir()
    monkeypatch.setattr("app.core.config.PLUGINS_DIR", tmp_path)
    assert cap_limits.local_engine_ids() == ["alpha"]


def test_the_check_still_works_from_local_manifests_when_the_registry_raises(client, machine, monkeypatch):
    def boom():
        raise RuntimeError("server unreachable")

    monkeypatch.setattr("app.engines.registry.load_engine_registry", boom)
    resp = client.post("/api/settings", json={"tts_parallel_cap": 4})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 4)]
    assert client.post("/api/settings", json={"tts_parallel_cap": 1}).status_code == 200


def test_the_concurrency_memory_sample_runs_off_the_event_loop(machine, monkeypatch):
    import asyncio
    import threading

    import httpx

    from app.api.web import app as fastapi_app

    sample_thread = []

    def recording_sampler():
        sample_thread.append(threading.get_ident())
        return dict(MAC)

    monkeypatch.setattr("app.api.routers.cap_guard.sample_resources", recording_sampler)

    async def scenario():
        loop_thread = threading.get_ident()
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as ac:
            resp = await ac.get("/api/engines/concurrency")
        return loop_thread, resp.status_code

    loop_thread, status = asyncio.run(scenario())
    assert status == 200
    assert sample_thread
    assert loop_thread not in sample_thread, "the memory sample ran on the event loop thread"


def test_the_settings_check_and_write_run_off_the_event_loop(machine, monkeypatch):
    import asyncio
    import threading

    import httpx

    from app.api.routers import cap_guard
    from app.api.web import app as fastapi_app

    real_check = cap_guard.refuse_if_unsafe_settings
    guard_thread = []

    def recording_check(updates):
        guard_thread.append(threading.get_ident())
        return real_check(updates)

    monkeypatch.setattr(cap_guard, "refuse_if_unsafe_settings", recording_check)

    async def scenario():
        loop_thread = threading.get_ident()
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as ac:
            resp = await ac.post("/api/settings", json={"tts_parallel_cap": 1})
        return loop_thread, resp.status_code

    loop_thread, status = asyncio.run(scenario())
    assert status == 200
    assert len(guard_thread) == 1
    assert guard_thread[0] != loop_thread, "the cap check ran on the event loop thread"


def test_get_concurrency_agrees_with_the_guard_when_the_server_registry_is_empty(installed_cloud_engine, client, machine, monkeypatch):
    monkeypatch.setattr("app.engines.registry.load_engine_registry", lambda: {})
    body = client.get("/api/engines/concurrency").json()
    by_id = {e["engine_id"]: e for e in body["engines"]}
    assert {"xtts", "voxtral", "mixed"} <= set(by_id)
    assert by_id["xtts"]["safe_max"] == 1
    assert body["global_safe_max"] == 1
    refusal = client.post("/api/settings", json={"tts_parallel_cap": 8})
    assert refusal.status_code == 422
    assert refusal.json()["detail"]["violations"][0]["safe_maximum"] == body["global_safe_max"]
    assert refusal.json()["detail"]["violations"][0]["hard_maximum"] == body["global_hard_max"]


def _lock_is_held_by_someone(lock):
    """True when another thread cannot take the lock right now (so the caller holds it)."""
    import threading

    result = {}

    def probe():
        got = lock.acquire(blocking=False)
        if got:
            lock.release()
        result["free"] = got

    thread = threading.Thread(target=probe)
    thread.start()
    thread.join(timeout=5)
    return not result["free"]


def test_post_writes_while_holding_the_cap_lock(client, machine, monkeypatch):
    from app.api.routers import cap_guard, system

    real = system.update_settings
    seen = []

    def spy(updates):
        seen.append(_lock_is_held_by_someone(cap_guard.cap_write_lock))
        return real(updates)

    monkeypatch.setattr(system, "update_settings", spy)
    assert client.post("/api/settings", json={"tts_parallel_cap": 1}).status_code == 200
    assert seen == [True]


def test_put_writes_while_holding_the_cap_lock(client, machine, monkeypatch):
    import app.db.state as state
    from app.api.routers import cap_guard

    real = state.set_engine_cap
    seen = []

    def spy(engine_id, cap):
        seen.append(_lock_is_held_by_someone(cap_guard.cap_write_lock))
        return real(engine_id, cap)

    monkeypatch.setattr(state, "set_engine_cap", spy)
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 1}).status_code == 200
    assert seen == [True]


def test_post_between_safe_and_hard_saves(client, machine):
    update_settings({"tts_parallel_cap": 1})
    assert client.post("/api/settings", json={"tts_parallel_cap": 2}).status_code == 200
    assert get_settings()["tts_parallel_cap"] == 2
    assert client.put("/api/engines/xtts/concurrency", json={"cap": 2}).status_code == 200
    assert get_settings()["tts_engine_caps"] == {"xtts": 2}


def test_get_concurrency_reports_an_unset_cap_as_automatic(client, monkeypatch, tmp_path):
    from app.db import state as state_module

    # A private state file, so no earlier test's saved cap can make this one order-dependent.
    monkeypatch.setattr(state_module, "STATE_FILE", tmp_path / "state.json")
    monkeypatch.setattr("app.api.routers.cap_guard.sample_resources", lambda: dict(MAC))
    body = client.get("/api/engines/concurrency").json()
    assert body["global_cap_is_auto"] is True
    assert body["global_cap"] == 1  # min(2, global safe max 1) on the Mac


def test_get_concurrency_reports_a_saved_cap_as_explicit(client, machine):
    body = client.get("/api/engines/concurrency").json()
    assert body["global_cap_is_auto"] is False
    assert body["global_cap"] == 2


def test_put_concurrency_on_an_unset_install_reports_the_automatic_cap_like_get(client, monkeypatch, tmp_path):
    from app.db import state as state_module
    from app.orchestration.scheduler import cap_default

    monkeypatch.setattr(state_module, "STATE_FILE", tmp_path / "state.json")
    monkeypatch.setattr("app.api.routers.cap_guard.sample_resources", lambda: dict(MAC))
    monkeypatch.setattr(cap_default, "_default_sampler", lambda: dict(MAC))

    response = client.put("/api/engines/xtts/concurrency", json={"cap": None})

    assert response.status_code == 200
    body = response.json()
    assert body["requested_cap"] == 1  # min(2, safe max 1) on the Mac, not the old default 2
    assert body["effective_cap"] == 1
    assert client.get("/api/engines/concurrency").json()["global_cap"] == body["requested_cap"]


@pytest.fixture
def unset_tight_machine(monkeypatch, tmp_path):
    """No saved cap (private state file) on a machine whose hard limit is 1."""
    from app.db import state as state_module

    monkeypatch.setattr(state_module, "STATE_FILE", tmp_path / "state.json")
    tight = {**MAC, "ram_total_gb": 24576 / 1024, "ram_available_gb": 5000 / 1024}
    monkeypatch.setattr("app.api.routers.cap_guard.sample_resources", lambda: dict(tight))


def test_unset_cap_on_a_hard_1_machine_refuses_a_post_of_2(client, unset_tight_machine):
    resp = client.post("/api/settings", json={"tts_parallel_cap": 2})
    assert resp.status_code == 422
    assert resp.json()["detail"]["violations"] == [_xtts_violation("tts_parallel_cap", 2, hard_maximum=1)]


def test_unset_cap_on_a_hard_1_machine_allows_a_voxtral_override_of_1(client, unset_tight_machine):
    assert client.put("/api/engines/voxtral/concurrency", json={"cap": 1}).status_code == 200


# --- #286: the running cap is the saved one clamped to the hard limit ------------


def test_get_concurrency_reports_a_saved_cap_running_lower_for_memory(client, machine):
    """A cap saved before the save-time check (written straight to the store) runs at the hard limit."""
    update_settings({"tts_parallel_cap": 4})
    body = client.get("/api/engines/concurrency").json()
    assert body["global_cap"] == 4
    assert body["global_running_cap"] == 2
    by_id = {e["engine_id"]: e for e in body["engines"]}
    assert (by_id["xtts"]["requested_cap"], by_id["xtts"]["effective_cap"]) == (4, 2)
    assert by_id["xtts"]["limited_by"] == "memory"
    assert (by_id["voxtral"]["effective_cap"], by_id["voxtral"]["limited_by"]) == (1, "engine")


def test_get_concurrency_reports_no_limit_when_the_saved_cap_runs_as_saved(client, machine):
    machine["sample"] = AMPLE
    update_settings({"tts_parallel_cap": 4})
    body = client.get("/api/engines/concurrency").json()
    assert body["global_running_cap"] == 4
    xtts = {e["engine_id"]: e for e in body["engines"]}["xtts"]
    assert (xtts["effective_cap"], xtts["limited_by"]) == (4, None)


# --- #387 F1: a value that could never take effect is refused at the write boundary ---


def test_post_global_cap_above_the_backstop_is_refused_as_out_of_range(client, machine):
    from app.orchestration.scheduler.resources import MAX_GLOBAL_CONCURRENT_SYNTHESIS

    machine["sample"] = AMPLE
    resp = client.post("/api/settings", json={"tts_parallel_cap": MAX_GLOBAL_CONCURRENT_SYNTHESIS + 1})
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert detail["code"] == "cap_out_of_range"
    assert detail["message"] == f"cap must be between 1 and {MAX_GLOBAL_CONCURRENT_SYNTHESIS}"
    assert get_settings()["tts_parallel_cap"] == 2
    assert client.post("/api/settings", json={"tts_parallel_cap": MAX_GLOBAL_CONCURRENT_SYNTHESIS}).status_code == 200


def test_post_engine_override_above_its_manifest_ceiling_is_refused_as_out_of_range(client, machine):
    machine["sample"] = AMPLE
    resp = client.post("/api/settings", json={"tts_engine_caps": {"voxtral": 2}, "safe_mode": True})
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert detail["code"] == "cap_out_of_range"
    assert detail["message"] == "voxtral cap must be between 1 and 1"
    assert get_settings()["tts_engine_caps"] == {}
    assert get_settings()["safe_mode"] is False


def test_an_unchanged_stale_override_sent_back_does_not_block_another_engines_change(client, machine):
    """Only the values a request changes are range-checked; an old stored value is never rewritten."""
    machine["sample"] = AMPLE
    update_settings({"tts_engine_caps": {"voxtral": 3}})  # stored before the range check existed
    resp = client.post("/api/settings", json={"tts_engine_caps": {"voxtral": 3, "xtts": 1}})
    assert resp.status_code == 200
    assert get_settings()["tts_engine_caps"] == {"voxtral": 3, "xtts": 1}
