"""Job kind: what a queue job does, kept apart from the engine that runs it (#337).

``engine`` on a queue row used to double as the job kind: ``voice_test``,
``voice_build``, ``audiobook``, ``mixed`` and ``api_synthesis`` all travelled in
it, so the UI switched on ``engine`` to label and filter rows. ``kind`` now
carries that meaning and ``engine`` is free to carry the real engine id (a
gateway job is ``kind="api_synthesis"``, ``engine="xtts"``).

The ``processing_queue`` table has no ``kind`` column yet (adding one is a
schema migration, held for the owner), so rows written before or without a
kind still hold the kind value in ``engine``. ``resolve_job_kind`` is the one
explicit, removable compatibility adapter that reads it back; nothing else may
map engine values to kinds.
"""

from __future__ import annotations

from typing import Optional

# Closed vocabulary. ``app.db.models.JobKind`` mirrors it.
JOB_KINDS: frozenset[str] = frozenset({
    "synthesis",
    "mixed",
    "assembly",
    "voice_build",
    "voice_test",
    "voice_ab_test",
    "api_synthesis",
})

# Orchestrator task types -> kind.
_TASK_TYPE_KINDS: dict[str, str] = {
    "synthesis": "synthesis",
    "api_synthesis": "api_synthesis",
    "assembly": "assembly",
    "sample_build": "voice_build",
    "sample_test": "voice_test",
    "voice_build": "voice_build",
    "voice_test": "voice_test",
}

# Compatibility adapter: kind values stored in the ``engine`` column of rows
# written before ``kind`` existed. Remove with the processing_queue kind
# migration.
_LEGACY_ENGINE_KINDS: dict[str, str] = {
    "audiobook": "assembly",
    "voice_build": "voice_build",
    "voice_test": "voice_test",
    "voice_ab_test": "voice_ab_test",
    "api_synthesis": "api_synthesis",
    "mixed": "mixed",
    "synthesis": "synthesis",
    "sample_build": "voice_build",
    "sample_test": "voice_test",
}


def kind_for_task_type(task_type: Optional[str], engine_id: Optional[str] = None) -> str:
    """Kind of a job created for an orchestrator task type.

    A ``synthesis`` task routed to the mixed engine is a ``mixed`` job, the same
    kind ``resolve_job_kind`` gives a route-created row for it.
    """
    kind = _TASK_TYPE_KINDS.get(str(task_type or ""), "synthesis")
    if kind == "synthesis":
        return resolve_job_kind(engine=engine_id)
    return kind


def resolve_job_kind(*, kind: Optional[str] = None, engine: Optional[str] = None) -> str:
    """An explicit kind wins; otherwise read a legacy kind value out of ``engine``.

    A real engine id (``xtts``, a cloud engine) resolves to ``synthesis``.
    """
    if kind in JOB_KINDS:
        return str(kind)
    return _LEGACY_ENGINE_KINDS.get(str(engine or "").lower(), "synthesis")
