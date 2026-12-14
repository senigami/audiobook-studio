from app.orchestration.scheduler.orchestrator import create_orchestrator, TaskOrchestrator

def test_create_orchestrator_returns_singleton():
    """create_orchestrator should return the same instance across calls."""
    # Reset singleton state if any
    import app.orchestration.scheduler.orchestrator as orch_mod
    orch_mod._GLOBAL_ORCHESTRATOR = None

    o1 = create_orchestrator()
    o2 = create_orchestrator()
    assert o1 is o2
    assert isinstance(o1, TaskOrchestrator)
