"""The §4A enrich kernel lives in ``progress/enrich.py`` and is mixed into ``ProgressService``.

The move is behavior-preserving; the progress suites (snapshot enrich, contract
v1.4.0, load-aware ETA, segment composition, websocket broadcast) exercise the
math. These tests pin the wiring so a later edit cannot quietly fork the kernel
back into ``service.py`` or shadow it there.
"""

from __future__ import annotations

from app.orchestration.progress import enrich as enrich_module
from app.orchestration.progress import service as service_module
from app.orchestration.progress.emit_gate import EmitGateMixin
from app.orchestration.progress.enrich import EnrichMixin, _resolve_pool_cap
from app.orchestration.progress.eta import estimate_eta_seconds
from app.orchestration.progress.service import ProgressService


def test_progress_service_mixes_in_the_enrich_kernel():
    assert issubclass(ProgressService, EnrichMixin)
    assert issubclass(ProgressService, EmitGateMixin)
    assert ProgressService.enrich is EnrichMixin.enrich
    assert ProgressService._segment_baseline_confidence is EnrichMixin._segment_baseline_confidence


def test_service_module_does_not_redefine_the_kernel():
    assert "enrich" not in vars(ProgressService)
    assert "_segment_baseline_confidence" not in vars(ProgressService)
    assert not hasattr(service_module, "_resolve_pool_cap")
    assert enrich_module._resolve_pool_cap is _resolve_pool_cap


def test_unresolvable_pool_cap_falls_back_to_single_stream():
    assert _resolve_pool_cap("") == 1


def test_enrich_runs_on_a_service_instance_through_the_mixin():
    svc = ProgressService(
        reconcile_fn=lambda **kwargs: kwargs,
        eta_fn=estimate_eta_seconds,
        broadcaster=lambda **kwargs: None,
        wall_clock=lambda: 1000.0,
        monotonic_clock=lambda: 50.0,
    )
    out = svc.enrich("job-x", {"status": "done", "progress": 1.0, "grouped_progress": 0.9})
    assert out["progress"] == 1.0
    assert out["grouped_progress"] == 1.0
