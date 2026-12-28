"""Scheduler resource-claim helpers.

This module owns the normalized resource model that replaces ad-hoc worker
locks and engine-specific scheduling branches.

A ``ResourceClaim`` declares what hardware a task needs.  The scheduler
evaluates claims against current availability before allowing a task to run.

Per-engine-class counting semaphores (Studio 2.0 W-PAR task 001)
-----------------------------------------------------------------
``EngineClassSemaphore`` is a counting semaphore keyed by engine class
(``"gpu"``, ``"cpu_heavy"``, ``"cloud"``).  Each engine declares its safe
concurrency via ``behavior.max_concurrent_workers`` in its manifest; the
scheduler sizes the semaphore to that cap.  Admission is on by default
(``ENGINE_CLASS_ADMISSION``, see ``_engine_class_admission_enabled``) — an
engine whose manifest cap is still 1 behaves byte-identically to the old
binary gates (INV-1), but engines with a higher cap now actually admit that
many concurrent tasks.

No engine-ID string comparisons are permitted in this module (INV-5).
Semaphore keys are engine-class strings derived from the manifest resource
block, not engine_id strings.

Deprecated aliases
------------------
``GpuAdmissionGate`` and ``ExclusiveAdmissionGate`` are preserved as thin
wrappers around ``get_engine_semaphore`` so existing callers compile and pass.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from dataclasses import dataclass
from typing import Optional

# EngineClassSemaphore FIFO waiter fairness (issue: chapters admitted out of
# submission order — see EngineClassSemaphore docstring): a waiter not seen
# in this long is presumed dead (crashed/cancelled without a clean release)
# and pruned from the queue-position ledger rather than blocking admission
# forever. Generous relative to the ~1s admission poll interval used by
# StudioOrchestrator.submit()'s wait loop.
_STALE_WAITER_SECONDS = 10.0

logger = logging.getLogger(__name__)
_pause_flag = threading.Event()
# Wall-clock pause history, so elapsed-time estimates can leave paused time out.
_pause_started_at: Optional[float] = None
_pause_intervals: list[tuple[float, float]] = []

# Task id -> position in the stored queue order, set by the orchestrator's
# admission pass. Replaced wholesale (never mutated), so a reader needs no lock.
_admission_rank: dict[str, int] = {}


def set_admission_order(task_ids: list[str]) -> None:
    """Make semaphore FIFO fairness follow ``task_ids`` instead of arrival order.

    Tasks not listed (segment children) keep their arrival order and queue
    behind the listed ones.
    """
    global _admission_rank
    _admission_rank = {tid: idx for idx, tid in enumerate(task_ids)}


def _wait_key(task_id: str, seq: int) -> tuple[int, int]:
    return (_admission_rank.get(task_id, len(_admission_rank)), seq)

# Global concurrency backstop — checked before the per-engine-class semaphore.
# Prevents a misconfigured or newly-added engine from saturating the host.
# Override via environment variable MAX_GLOBAL_CONCURRENT_SYNTHESIS (default 8).
MAX_GLOBAL_CONCURRENT_SYNTHESIS: int = int(
    os.environ.get("MAX_GLOBAL_CONCURRENT_SYNTHESIS", "8")
)


# Key under which ``reserve_task_resources`` records the admission mode it
# actually used, so ``release_task_resources`` can mirror it (issue #199).
CLASS_ADMISSION_KEY = "_class_admission_at_reserve"

# Chapter-level admission pool (issue #228) — separate engine-class from any
# segment-level pool so a chapter can never deadlock against its own
# children (see ``ResourceClaim.chapter_admission``). ``manifest_max`` is a
# structural ceiling well above any realistic ``tts_parallel_cap`` value; the
# live/effective limit is resolved fresh on every admission attempt from the
# real setting via ``resolve_live_effective_cap``.
CHAPTER_ADMISSION_ENGINE_CLASS = "chapter_admission"
CHAPTER_ADMISSION_MANIFEST_MAX = 64


def _engine_class_admission_enabled() -> bool:
    """Whether per-engine-class semaphore admission is active.

    Default ON (2026-07-06, owner directive): parallel rendering is the
    shipped default end-to-end now, so per-engine-class semaphore admission
    is active unless explicitly disabled. W-PAR shipped this dark from task
    001 through task 007 (default OFF, single shared exclusive gate,
    byte-identical to pre-W-PAR behavior) while the settings/UI surface and
    ETA math caught up — that transitional period is over.

    When explicitly *disabled*, a claim's ``engine_class`` is ignored and
    every synthesis-class task (anything that previously held the exclusive
    or GPU gate) routes through the legacy single-flight exclusive gate.

    Override via env ``ENGINE_CLASS_ADMISSION`` (``"0"``/``"false"``/``"no"``/
    ``"off"`` to disable; any other value, including unset, enables it).
    Read per-call so tests can toggle it without re-importing the module.
    """
    raw = os.environ.get("ENGINE_CLASS_ADMISSION", "").strip().lower()
    return raw not in {"0", "false", "no", "off"}


def is_paused() -> bool:
    """Return whether the task orchestrator is currently paused."""
    return _pause_flag.is_set()


def set_paused(value: bool) -> None:
    """Set the global pause state for the task orchestrator."""
    global _pause_started_at
    from app.db.state import update_settings
    if value and _pause_started_at is None:
        _pause_started_at = time.time()
    elif not value and _pause_started_at is not None:
        _pause_intervals.append((_pause_started_at, time.time()))
        _pause_started_at = None
    if value:
        _pause_flag.set()
        update_settings({"is_paused": True})
    else:
        _pause_flag.clear()
        update_settings({"is_paused": False})


def paused_seconds_between(start: float, end: float) -> float:
    """Seconds of ``[start, end]`` the queue spent paused; never more than the window."""
    intervals = list(_pause_intervals)
    open_since = _pause_started_at
    if open_since is not None:
        intervals.append((open_since, end))
    return sum(max(0.0, min(end, stop) - max(start, begin)) for begin, stop in intervals)


@dataclass(frozen=True)
class ResourceClaim:
    """Normalized resource requirements for a scheduled task.

    Attributes:
        gpu: Whether the task needs exclusive GPU access.
        vram_mb: Estimated VRAM usage in megabytes.
        cpu_heavy: Whether the task does sustained heavy CPU work.
        engine_class: Engine-class string used to key the counting semaphore.
            Derived from the manifest resource block: ``"gpu"`` if
            ``resource.gpu``, ``"cpu_heavy"`` if ``resource.cpu_heavy``,
            else ``"cloud"``.  Empty string means ``"exclusive"``
            (legacy compat).
        cap: Structural ceiling for this engine class — the manifest's
            declared ``behavior.max_concurrent_workers`` (default 1). This is
            the value semaphores are ever grown to via ``ensure_min_cap``; it
            is NOT the live/effective concurrency limit (task 014 — the
            effective limit is resolved fresh on every admission attempt from
            ``manifest_max`` + current settings, see ``reserve_task_resources``).
        engine_id: Concrete engine identifier (e.g. ``"tts_xtts"``). Optional —
            when set, admission also enforces a per-engine-id ceiling
            independent of the shared ``engine_class`` semaphore (task 007,
            folded-in review finding), so this engine's own declared cap can
            never be inflated by a same-class sibling's larger request.
        manifest_max: The manifest's declared ``behavior.max_concurrent_workers``
            ceiling (task 014). Carried alongside ``cap`` (same value for
            claims built by ``_manifest_resource_claim``) so
            ``reserve_task_resources`` can resolve a live, settings-driven
            limit fresh on every admission attempt without ever mutating the
            structural ceiling a semaphore was grown to.
    """

    gpu: bool = False
    vram_mb: int = 0
    cpu_heavy: bool = False
    exclusive: bool = False
    engine_class: str = ""
    cap: int = 1
    engine_id: str = ""
    manifest_max: int = 1

    @classmethod
    def none(cls) -> "ResourceClaim":
        """Return a claim for tasks that need no special resources."""
        return cls()

    @classmethod
    def exclusive_claim(cls) -> "ResourceClaim":
        """Return a claim for tasks that must run one-at-a-time."""
        return cls(exclusive=True, engine_class="exclusive", cap=1)

    @classmethod
    def gpu_heavy(cls, vram_mb: int = 4000) -> "ResourceClaim":
        """Return a claim for GPU-heavy synthesis tasks."""
        return cls(gpu=True, vram_mb=vram_mb, cpu_heavy=True, engine_class="gpu", cap=1)

    @classmethod
    def chapter_admission(cls) -> "ResourceClaim":
        """Return a claim for chapter-level admission gating (issue #228).

        ``ChapterSynthesisTask`` previously carried no ``resource_claim`` at
        all, so ``_claim_to_dict(None)`` produced an empty ``engine_class``
        and every gate in ``reserve_task_resources`` — including the global
        backstop — was skipped: chapters were admitted unconditionally,
        regardless of ``tts_parallel_cap``.

        This claim gives chapters their OWN engine-class/engine-id pool
        (``CHAPTER_ADMISSION_ENGINE_CLASS``), deliberately separate from any
        per-engine segment pool. Sharing a pool with segments would deadlock
        at cap=1: the parent chapter would hold the only slot while its own
        child segments wait forever for a slot the parent itself is holding.
        ``manifest_max`` is set well above any real cap so it never actually
        clamps — the live limit still tracks the operator's ``tts_parallel_cap``
        setting via the existing ``resolve_live_effective_cap`` machinery.

        This engine class is also exempt from the global cap backstop in
        ``reserve_task_resources`` (a second issue found by adversarial
        review after this claim shipped): a chapter holds its slot for its
        entire lifetime, so counting it against the same
        ``MAX_GLOBAL_CONCURRENT_SYNTHESIS`` pool its own children draw from
        deadlocks once enough chapters are admitted to fill that pool with
        parents alone. The chapter itself claims no GPU/model resource — only
        its children do, and they still go through the global backstop
        normally — so this class needs only its own dedicated semaphore, not
        the global one too.
        """
        return cls(
            engine_class=CHAPTER_ADMISSION_ENGINE_CLASS,
            cap=CHAPTER_ADMISSION_MANIFEST_MAX,
            engine_id=CHAPTER_ADMISSION_ENGINE_CLASS,
            manifest_max=CHAPTER_ADMISSION_MANIFEST_MAX,
        )

    @classmethod
    def from_engine_manifest(cls, manifest: object) -> "ResourceClaim":
        """Build a ResourceClaim from an engine manifest's resource profile.

        Args:
            manifest: An ``EngineManifestModel`` instance.

        Returns:
            ResourceClaim: Claim derived from the manifest's resource profile.
        """
        resource = getattr(manifest, "resource", None)
        if resource is None:
            return cls.none()
        return cls(
            gpu=bool(getattr(resource, "gpu", False)),
            vram_mb=int(getattr(resource, "vram_mb", 0)),
            cpu_heavy=bool(getattr(resource, "cpu_heavy", False)),
            exclusive=bool(getattr(resource, "exclusive", False)),
        )


# ===========================================================================
# EngineClassSemaphore — counting semaphore keyed by engine class
# ===========================================================================


class EngineClassSemaphore:
    """Counting semaphore for one engine class.

    Admits up to ``cap`` concurrent tasks.  Tracks active task IDs for
    diagnostics.  Thread-safe for single-process use.

    Args:
        cap: Maximum number of concurrent slots (≥ 1).
        class_name: Optional engine-class key this semaphore was created for.
            When set to ``"exclusive"`` the semaphore hard-pins cap to 1 and
            rejects any attempt to construct or grow it past 1 (task 007,
            folded-in review finding). Today only ``ResourceClaim.exclusive_claim()``
            ever requests this class (always at cap=1) — this makes that
            invariant an explicit, enforced contract instead of an accident.
    """

    def __init__(self, cap: int = 1, *, class_name: str = "") -> None:
        if cap < 1:
            raise ValueError(f"cap must be ≥ 1, got {cap}")
        if class_name == "exclusive" and cap > 1:
            raise ValueError(
                f"the 'exclusive' engine class must never be requested at cap > 1 (got {cap}) — "
                "it is reserved for single-flight tasks."
            )
        self._cap = cap
        self._class_name = class_name
        self._lock = threading.Lock()
        self._active_ids: set[str] = set()
        # FIFO waiter fairness: each task_id's first `try_acquire` call
        # (while denied) registers its place in line. A free slot is only
        # ever granted to the earliest still-waiting task_id — see
        # `try_acquire` below. `_next_seq` is monotonically increasing so a
        # newly-arriving waiter always sorts behind every existing one.
        self._waiters: dict[str, tuple[int, float]] = {}  # task_id -> (seq, last_seen)
        self._next_seq = 0

    def _prune_stale_waiters_locked(self, now: float) -> None:
        stale = [tid for tid, (_, last_seen) in self._waiters.items() if now - last_seen > _STALE_WAITER_SECONDS]
        for tid in stale:
            logger.debug("Engine-class waiter %s pruned as stale (no poll in %.1fs).", tid, _STALE_WAITER_SECONDS)
            del self._waiters[tid]

    def try_acquire(self, task_id: str, limit: Optional[int] = None) -> tuple[bool, Optional[str]]:
        """Non-blocking attempt to acquire one slot for ``task_id``.

        ``self._cap`` is the structural ceiling (grown only via
        ``ensure_min_cap``, from the manifest's declared
        ``max_concurrent_workers``). ``limit``, when passed, is the *live*
        limit — resolved fresh by the caller on every admission attempt
        (e.g. from current settings, task 014) and never stored on this
        semaphore. The effective admission threshold is
        ``min(self._cap, limit)`` when ``limit`` is given, else ``self._cap``
        — a live limit can only ever narrow admission, never widen it past
        the structural ceiling. This is race-free by construction: the
        comparison and the slot grant happen atomically under ``self._lock``;
        a settings write landing between a caller reading settings and
        calling this method is indistinguishable from the write having
        happened a moment earlier or later.

        Args:
            task_id: Identifier for the task requesting a slot.
            limit: Optional live limit to apply in addition to the structural
                ceiling. When omitted, behavior is byte-identical to before
                this parameter existed.

        Returns:
            ``(True, None)`` when a slot was acquired.
            ``(False, reason_str)`` when all slots are taken.
        """
        with self._lock:
            now = time.monotonic()
            self._prune_stale_waiters_locked(now)

            effective = self._cap if limit is None else max(1, min(self._cap, limit))
            if len(self._active_ids) < effective:
                # FIFO fairness: when OTHER tasks are already waiting, a slot
                # only goes to the earliest-registered waiter — never to
                # whichever task's poll happens to land first. A task with
                # no registered wait (its very first call, or already the
                # sole/earliest waiter) is admitted immediately, matching
                # today's behavior when there is no contention.
                other_waiters = {
                    tid: _wait_key(tid, seq) for tid, (seq, _) in self._waiters.items() if tid != task_id
                }
                if other_waiters:
                    my_seq = self._waiters.get(task_id, (self._next_seq, now))[0]
                    earliest_key = min(other_waiters.values())
                    if _wait_key(task_id, my_seq) > earliest_key:
                        if task_id not in self._waiters:
                            self._waiters[task_id] = (self._next_seq, now)
                            self._next_seq += 1
                        else:
                            self._waiters[task_id] = (my_seq, now)
                        logger.debug(
                            "Engine-class slot free but %s must wait for earlier-queued task(s) first.",
                            task_id,
                        )
                        return False, "Waiting for an earlier-queued task to be admitted first."
                self._active_ids.add(task_id)
                self._waiters.pop(task_id, None)
                logger.debug(
                    "Engine-class slot acquired by %s (%d/%d active, cap=%d).",
                    task_id,
                    len(self._active_ids),
                    effective,
                    self._cap,
                )
                return True, None

            if task_id not in self._waiters:
                self._waiters[task_id] = (self._next_seq, now)
                self._next_seq += 1
            else:
                seq, _ = self._waiters[task_id]
                self._waiters[task_id] = (seq, now)

            sample = next(iter(self._active_ids), "unknown")
            reason = (
                f"All {effective} slot(s) for this engine class are occupied "
                f"(e.g. task {sample!r}). "
                "This task will run when a current synthesis completes."
            )
            logger.debug(
                "Engine-class slot unavailable for %s (%d/%d slots taken, cap=%d).",
                task_id,
                len(self._active_ids),
                effective,
                self._cap,
            )
            return False, reason

    def release(self, task_id: str) -> None:
        """Release the slot held by ``task_id``.

        No-op if ``task_id`` is not currently active (safe for crash-recovery
        and double-release scenarios).
        """
        with self._lock:
            self._waiters.pop(task_id, None)
            if task_id in self._active_ids:
                self._active_ids.discard(task_id)
                logger.debug(
                    "Engine-class slot released by %s (%d/%d active).",
                    task_id,
                    len(self._active_ids),
                    self._cap,
                )
            else:
                logger.debug(
                    "Engine-class release by %s ignored — not in active set.",
                    task_id,
                )

    def forget_waiter(self, task_id: str) -> None:
        """Drop ``task_id`` from the FIFO ledger without touching a slot it may hold."""
        with self._lock:
            self._waiters.pop(task_id, None)

    @property
    def active_count(self) -> int:
        """Number of slots currently held."""
        with self._lock:
            return len(self._active_ids)

    @property
    def active_task_id(self) -> Optional[str]:
        """Return one held task ID (useful for cap=1 diagnostics), or None."""
        with self._lock:
            return next(iter(self._active_ids), None)

    def reset(self) -> None:
        """Force-release all slots (used in testing and crash recovery)."""
        with self._lock:
            self._active_ids.clear()
            self._waiters.clear()

    def ensure_min_cap(self, cap: int) -> None:
        """Grow this semaphore's capacity to at least ``cap`` (never shrinks).

        Fixed 2026-07-03: capacity used to be frozen forever at whichever
        caller happened to create the singleton first — silently ignoring
        every later, possibly more-authoritative, cap request. In practice
        any caller that asked for a smaller cap before the real
        manifest-derived claim ever ran (e.g. a deprecated legacy gate, or
        an unrelated test resetting the same engine-class key) would
        permanently lock out real concurrency for that engine class, with no
        error or warning. Growing (never shrinking) makes the manifest's
        intended cap self-healing regardless of call order, while never
        surprising an in-flight caller with a sudden capacity *decrease*.
        """
        with self._lock:
            if self._class_name == "exclusive" and cap > 1:
                raise ValueError(
                    f"the 'exclusive' engine class must never grow past cap=1 (requested {cap})."
                )
            if cap > self._cap:
                logger.info(
                    "Engine-class semaphore cap grew %d -> %d.", self._cap, cap
                )
                self._cap = cap
            elif cap < self._cap:
                # Mirror-image of the bug this method fixes: silently ignoring
                # a *smaller* request is exactly as surprising as the old
                # silently-frozen-forever behavior, just in the other
                # direction (e.g. an operator lowers max_concurrent_workers
                # after OOMs and expects the next task to respect it). Never
                # shrink live (would risk violating an in-flight admission
                # decision) — but make the mismatch visible instead of silent.
                logger.warning(
                    "Engine-class semaphore requested cap %d is smaller than "
                    "the current cap %d — capacity does NOT shrink at "
                    "runtime; restart the process for a lowered manifest cap "
                    "to take effect.",
                    cap,
                    self._cap,
                )


# ===========================================================================
# Module-level semaphore registry (keyed by engine_class string)
# ===========================================================================

_engine_semaphores: dict[str, EngineClassSemaphore] = {}
_semaphore_registry_lock = threading.Lock()


def get_engine_semaphore(engine_class: str, cap: int = 1) -> EngineClassSemaphore:
    """Return the module-level semaphore for ``engine_class``.

    Singletons are created lazily on the first call for a given class
    string. Subsequent calls with the same ``engine_class`` return the
    existing instance, growing its capacity to ``cap`` if ``cap`` is larger
    than what it currently has (see ``EngineClassSemaphore.ensure_min_cap``).
    Capacity never shrinks from a later call — only the first creation or a
    larger request can change it.

    Args:
        engine_class: Engine-class string (``"gpu"``, ``"cpu_heavy"``,
            ``"cloud"``, ``"exclusive"``, or any custom string).
        cap: Semaphore capacity. Used verbatim when creating a new instance;
            for an existing instance, grows its cap if this is larger.

    Returns:
        EngineClassSemaphore: The singleton for this class.
    """
    with _semaphore_registry_lock:
        if engine_class not in _engine_semaphores:
            _engine_semaphores[engine_class] = EngineClassSemaphore(
                cap=max(1, cap), class_name=engine_class
            )
            logger.debug(
                "Created EngineClassSemaphore(class=%r, cap=%d).", engine_class, cap
            )
        else:
            _engine_semaphores[engine_class].ensure_min_cap(max(1, cap))
        return _engine_semaphores[engine_class]


# Global cap backstop — checked before the per-engine semaphore.
_global_cap_gate = EngineClassSemaphore(cap=MAX_GLOBAL_CONCURRENT_SYNTHESIS)


# ===========================================================================
# Per-engine-ID semaphore registry (merge-gate finding, task 007)
# ===========================================================================
#
# The class-level registry above is keyed by ``engine_class`` (e.g. "gpu",
# "cloud"). Two DIFFERENT engine IDs that resolve to the SAME class (e.g. two
# future GPU-class plugins) would otherwise share ONE semaphore whose capacity
# is the growable maximum of whatever any of them requested (the grow-only
# self-healing fix from commit 7dd218aa) — so an engine declaring
# max_concurrent_workers=1 could silently be admitted for a second concurrent
# task purely because a co-resident engine of the same class asked for a
# larger cap first. Not live today (only XTTS resolves to "gpu"; voxtral and
# mixed resolve to "cloud" at cap=1), but a real latent bug for the next
# GPU-class or cpu_heavy-class plugin.
#
# Fix: an INDEPENDENT per-engine-id ceiling, checked alongside (never instead
# of) the existing class-level gate. A claim only opts into this extra gate by
# declaring ``engine_id`` in resource_claims — claims that omit it (all
# existing callers/tests as of task 001-006) are governed by the class gate
# alone, so this is purely additive and cannot make anything MORE restrictive
# than before for callers that haven't opted in.
_engine_id_semaphores: dict[str, EngineClassSemaphore] = {}
_engine_id_semaphore_registry_lock = threading.Lock()


def get_engine_id_semaphore(engine_id: str, cap: int = 1) -> EngineClassSemaphore:
    """Return the module-level per-engine-id semaphore for ``engine_id``.

    Mirrors ``get_engine_semaphore`` but keyed by the concrete engine ID
    rather than its shared engine class, so one engine's declared cap can
    never be inflated by a same-class sibling's larger request.

    This is a registry (dict-key) lookup, not a behavioral branch on the
    engine identity (INV-5) — the same code path runs for every key.

    Args:
        engine_id: Concrete engine identifier (e.g. ``"tts_xtts"``).
        cap: Semaphore capacity. Used verbatim when creating a new instance;
            for an existing instance, grows its cap if this is larger
            (never shrinks — same contract as ``get_engine_semaphore``).

    Returns:
        EngineClassSemaphore: The singleton for this engine ID.
    """
    registry_key = engine_id
    with _engine_id_semaphore_registry_lock:
        if registry_key not in _engine_id_semaphores:
            _engine_id_semaphores[registry_key] = EngineClassSemaphore(cap=max(1, cap))
            logger.debug(
                "Created per-engine-id semaphore(engine_id=%r, cap=%d).", engine_id, cap
            )
        else:
            _engine_id_semaphores[registry_key].ensure_min_cap(max(1, cap))
        return _engine_id_semaphores[registry_key]


def forget_waiter(task_id: str) -> None:
    """Remove ``task_id`` from every semaphore's FIFO ledger.

    For a task that stopped waiting without a slot (cancelled, failed): its
    place in line would otherwise block later tasks until it went stale.
    """
    with _semaphore_registry_lock:
        class_sems = list(_engine_semaphores.values())
    with _engine_id_semaphore_registry_lock:
        id_sems = list(_engine_id_semaphores.values())
    for sem in (*class_sems, *id_sems, _global_cap_gate):
        sem.forget_waiter(task_id)


# ===========================================================================
# Deprecated binary gates — thin wrappers kept for backward compatibility
# ===========================================================================


class GpuAdmissionGate:
    """Deprecated. Legacy single-slot GPU gate for backward compatibility
    with existing tests and the pre-W-PAR "exclusive across all engines" path.

    Uses its own private ``EngineClassSemaphore(cap=1)`` — it must NOT be
    backed by the shared ``get_engine_semaphore`` registry.  Bug fixed
    2026-07-03: this gate used to call ``get_engine_semaphore("gpu", 1)``,
    which *eagerly registers* into the same registry a manifest-derived
    ``engine_class="gpu"`` claim also uses (``get_engine_semaphore`` caches
    by key and ignores ``cap`` for an existing entry).  Because this gate is
    constructed at module import time (``_gpu_gate = GpuAdmissionGate()``
    below), it always won the race and permanently capped every GPU-class
    engine at 1 concurrent task — silently ignoring the manifest's
    ``max_concurrent_workers`` even with ``ENGINE_CLASS_ADMISSION`` enabled.
    """

    def __init__(self) -> None:
        self._sem = EngineClassSemaphore(cap=1)

    def try_acquire(self, task_id: str) -> tuple[bool, Optional[str]]:
        admitted, reason = self._sem.try_acquire(task_id)
        if admitted:
            logger.debug("GPU slot acquired by task %s.", task_id)
        else:
            logger.debug("GPU slot unavailable for task %s.", task_id)
        return admitted, reason

    def release(self, task_id: str) -> None:
        self._sem.release(task_id)
        logger.debug("GPU slot released by task %s.", task_id)

    @property
    def active_task_id(self) -> Optional[str]:
        return self._sem.active_task_id

    def reset(self) -> None:
        self._sem.reset()


class ExclusiveAdmissionGate:
    """Deprecated. Legacy single-slot exclusive gate for backward
    compatibility with existing tests and the pre-W-PAR "exclusive across
    all engines" path.

    Uses its own private ``EngineClassSemaphore(cap=1)`` — see
    ``GpuAdmissionGate`` for why this must not share the manifest-driven
    registry (this class predates any real ``engine_class="exclusive"``
    manifest value, so it happened not to cause an observable bug, but it
    shared the same latent hazard and is fixed for the same reason).
    """

    def __init__(self) -> None:
        self._sem = EngineClassSemaphore(cap=1)

    def try_acquire(self, task_id: str) -> tuple[bool, Optional[str]]:
        admitted, reason = self._sem.try_acquire(task_id)
        if admitted:
            logger.debug("Exclusive slot acquired by task %s.", task_id)
        else:
            logger.debug("Exclusive slot unavailable for task %s.", task_id)
        return admitted, reason

    def release(self, task_id: str) -> None:
        self._sem.release(task_id)
        logger.debug("Exclusive slot released by task %s.", task_id)

    @property
    def active_task_id(self) -> Optional[str]:
        return self._sem.active_task_id

    def reset(self) -> None:
        self._sem.reset()


# Module-level singleton — one gate for the Studio process. Each has its own
# PRIVATE semaphore (not the shared engine-class registry, see class
# docstrings above) so real manifest-derived engine-class claims are never
# capped by these legacy single-flight gates.
_gpu_gate = GpuAdmissionGate()
_exclusive_gate = ExclusiveAdmissionGate()


def get_gpu_gate() -> GpuAdmissionGate:
    """Return the module-level GPU admission gate (deprecated wrapper)."""
    return _gpu_gate


def get_exclusive_gate() -> ExclusiveAdmissionGate:
    """Return the module-level single-flight admission gate (deprecated wrapper)."""
    return _exclusive_gate


# ===========================================================================
# Reserve / release
# ===========================================================================


def _reservation_result(
    *,
    admitted: bool,
    task_type: str,
    task_id: str,
    gpu: bool,
    vram_mb: int,
    cpu_heavy: bool,
    exclusive: bool,
    engine_class: str,
    waiting_reason: Optional[str],
) -> dict[str, object]:
    """Build the reservation result dict (single shape for all return paths)."""
    if admitted:
        logger.info(
            "Resources admitted for task %s (type=%s, engine_class=%r, gpu=%s, vram_mb=%d, exclusive=%s).",
            task_id, task_type, engine_class or "<legacy>", gpu, vram_mb, exclusive,
        )
    else:
        logger.info(
            "Resources DENIED for task %s (type=%s): %s", task_id, task_type, waiting_reason,
        )
    return {
        "admitted": admitted,
        "task_type": task_type,
        "task_id": task_id,
        "gpu": gpu,
        "vram_mb": vram_mb,
        "cpu_heavy": cpu_heavy,
        "exclusive": exclusive,
        "engine_class": engine_class,
        "waiting_reason": waiting_reason,
    }


def reserve_task_resources(
    *, task_type: str, resource_claims: dict[str, object]
) -> dict[str, object]:
    """Attempt to reserve resources for a scheduled task.

    Enforcement order:
    1. Pause gate.
    2. Global cap backstop (``MAX_GLOBAL_CONCURRENT_SYNTHESIS``).
    3. Per-engine-class semaphore (from ``engine_class`` + ``cap`` in claims,
       or legacy ``exclusive`` / ``gpu`` flags for backward compatibility).

    New optional keys in ``resource_claims``:
    - ``engine_class`` (str): Engine-class key for the counting semaphore.
      When absent, falls back to legacy ``exclusive`` / ``gpu`` logic.
    - ``cap`` (int): Structural ceiling — semaphores are only ever grown to
      this value (default 1; ignored for existing singletons' shrink).
    - ``manifest_max`` (int): Same ceiling value, carried alongside ``cap``
      (task 014). When present together with ``engine_id``, the *live*
      admission limit is resolved fresh on every call via
      ``resolve_live_effective_cap(engine_id, manifest_max)`` (``cap_default``, which
      clamps a saved cap to the hard limit, #286) and passed as
      ``limit`` to the per-engine-id semaphore's ``try_acquire`` (never the shared class
      semaphore), which is what makes a settings change to
      ``tts_parallel_cap``/``tts_engine_caps`` take effect on already-queued
      work without a restart (M7).

    Args:
        task_type: Queue task type requesting resources (used for logging).
        resource_claims: Normalized resource claims for the task.  Must
            include at minimum ``task_id`` (str).

    Returns:
        dict[str, object]: Reservation result with these keys:

        - ``admitted`` (bool): Whether the task was admitted.
        - ``task_type`` (str): Echo of the input task type.
        - ``gpu`` (bool): Whether GPU was claimed.
        - ``vram_mb`` (int): VRAM requested.
        - ``cpu_heavy`` (bool): Whether CPU-heavy flag was set.
        - ``exclusive`` (bool): Whether exclusive flag was set.
        - ``engine_class`` (str): Engine-class string used for admission.
        - ``waiting_reason`` (str | None): Human-readable reason when
          ``admitted`` is False.  None when admitted.
    """
    task_id = str(resource_claims.get("task_id", "unknown"))
    gpu = bool(resource_claims.get("gpu", False))
    vram_mb = int(resource_claims.get("vram_mb", 0))
    cpu_heavy = bool(resource_claims.get("cpu_heavy", False))
    exclusive = bool(resource_claims.get("exclusive", False))
    engine_class = str(resource_claims.get("engine_class", ""))
    cap = int(resource_claims.get("cap", 1))
    # Task 007 (review finding): optional per-engine-id ceiling, independent of
    # the shared class-level semaphore. Only claims that declare engine_id opt
    # into this extra gate; absent engine_id is a no-op (backward compatible).
    engine_id = str(resource_claims.get("engine_id", ""))
    # Task 014: the live/effective admission limit, resolved fresh below (once
    # engine_id is known to be non-empty) — kept separate from `cap`, which
    # remains the structural ceiling semaphores are grown to.
    live_limit: Optional[int] = None
    if engine_class and engine_id:
        manifest_max = resource_claims.get("manifest_max")
        if manifest_max is not None:
            from app.orchestration.scheduler.cap_default import resolve_live_effective_cap  # noqa: PLC0415

            live_limit = resolve_live_effective_cap(engine_id, int(manifest_max))

    waiting_reason: Optional[str] = None

    if is_paused():
        return {
            "admitted": False,
            "task_type": task_type,
            "task_id": task_id,
            "gpu": gpu,
            "vram_mb": vram_mb,
            "cpu_heavy": cpu_heavy,
            "exclusive": exclusive,
            "engine_class": engine_class,
            "waiting_reason": "Orchestrator is paused.",
        }

    admitted = True

    # --- Ships-dark gate (W-PAR task 001, INV-1) ---
    # Until per-engine-class admission is explicitly enabled (task 007), any
    # synthesis-class claim (engine_class set) is funnelled through the single
    # shared exclusive gate.  This preserves the pre-W-PAR invariant that xtts,
    # voxtral, mixed and API synthesis all serialize against ONE another — no
    # observable parallelism leaks in before the toggle.  W5 stays closed
    # because mixed (engine_class="cloud") now passes through the gate too.
    _class_admission = _engine_class_admission_enabled()
    # Issue #199: record the mode this reservation actually used, so
    # ``release_task_resources`` mirrors what was acquired instead of
    # re-reading a toggle that may have moved while the task was in flight.
    # Without this, a flip mid-task leaked the class/engine-id/global slots
    # silently (``release()`` is idempotent, so nothing errored).
    resource_claims[CLASS_ADMISSION_KEY] = _class_admission
    if engine_class and not _class_admission:
        admitted, waiting_reason = _exclusive_gate.try_acquire(task_id)
        return _reservation_result(
            admitted=admitted,
            task_type=task_type,
            task_id=task_id,
            gpu=gpu,
            vram_mb=vram_mb,
            cpu_heavy=cpu_heavy,
            exclusive=exclusive,
            engine_class=engine_class,
            waiting_reason=waiting_reason,
        )

    # --- Global cap backstop (checked before per-engine semaphore) ---
    # Only applies when a meaningful engine_class is claimed (not CPU-only
    # tasks that don't touch synthesis resources).
    #
    # Exemption (issue #228 follow-up): the chapter-admission class is
    # deliberately excluded. A ``ChapterSynthesisTask`` holds its slot for its
    # entire lifetime (until every child segment finishes), so counting it
    # against the SAME global pool its own children also draw from is a
    # parent-holds-the-only-slot deadlock, not just double counting — with
    # enough chapters admitted, the global pool fills with parents alone and
    # every child is denied forever. The chapter-admission engine class is
    # already capped by its own dedicated semaphore (see
    # ``ResourceClaim.chapter_admission``), which is sufficient: the chapter
    # itself consumes no GPU/model resources, only its children do, and those
    # children still go through the global backstop normally under their own
    # real engine_class.
    _used_global_cap = False
    if engine_class and engine_class != CHAPTER_ADMISSION_ENGINE_CLASS:
        global_admitted, global_reason = _global_cap_gate.try_acquire(task_id)
        if not global_admitted:
            return {
                "admitted": False,
                "task_type": task_type,
                "task_id": task_id,
                "gpu": gpu,
                "vram_mb": vram_mb,
                "cpu_heavy": cpu_heavy,
                "exclusive": exclusive,
                "engine_class": engine_class,
                "waiting_reason": global_reason,
            }
        _used_global_cap = True

    # --- Per-engine-class semaphore (new path) or legacy gates (old path) ---
    if engine_class:
        # New semaphore-based path: derive semaphore from engine_class + cap.
        # `cap` here is always the structural ceiling (ensure_min_cap never
        # shrinks); `live_limit` (task 014), when resolved above, narrows
        # admission for THIS call only — never mutates the semaphore itself.
        # The class semaphore is shared by every engine in the class, so it only
        # enforces its own cap. The engine's live limit belongs to its own id
        # semaphore below; applying it here let one engine's low cap throttle its siblings.
        assert live_limit is None or engine_id, "a live limit exists only for a claim that names its engine"
        sem = get_engine_semaphore(engine_class, cap)
        admitted, waiting_reason = sem.try_acquire(task_id)
        if admitted and engine_id:
            # Task 007 (review finding): a secondary per-engine-id ceiling so
            # this engine's OWN declared cap can never be inflated by a
            # same-class sibling engine that requested a larger cap first
            # (the class semaphore only ever grows — commit 7dd218aa).
            id_sem = get_engine_id_semaphore(engine_id, cap)
            id_admitted, id_reason = id_sem.try_acquire(task_id, limit=live_limit)
            if not id_admitted:
                sem.release(task_id)
                if _used_global_cap:
                    # Release here AND (harmlessly) again below: `release()`
                    # is documented idempotent for a task_id no longer held
                    # (crash-recovery / double-release safe), so falling
                    # through to the shared `if not admitted` release just
                    # below is a deliberate no-op, not a double-free.
                    _global_cap_gate.release(task_id)
                admitted = False
                waiting_reason = id_reason
        if not admitted and _used_global_cap:
            _global_cap_gate.release(task_id)
    else:
        # Legacy path: honour exclusive / gpu flags for backward compatibility.
        if exclusive:
            admitted, waiting_reason = _exclusive_gate.try_acquire(task_id)

        if admitted and gpu:
            gpu_admitted, gpu_waiting_reason = _gpu_gate.try_acquire(task_id)
            if not gpu_admitted:
                if exclusive:
                    _exclusive_gate.release(task_id)
                admitted = False
                waiting_reason = gpu_waiting_reason

    if admitted:
        logger.info(
            "Resources admitted for task %s (type=%s, engine_class=%r, gpu=%s, vram_mb=%d, exclusive=%s).",
            task_id,
            task_type,
            engine_class or "<legacy>",
            gpu,
            vram_mb,
            exclusive,
        )
    else:
        logger.info(
            "Resources DENIED for task %s (type=%s): %s",
            task_id,
            task_type,
            waiting_reason,
        )

    return {
        "admitted": admitted,
        "task_type": task_type,
        "task_id": task_id,
        "gpu": gpu,
        "vram_mb": vram_mb,
        "cpu_heavy": cpu_heavy,
        "exclusive": exclusive,
        "engine_class": engine_class,
        "waiting_reason": waiting_reason,
    }


def release_task_resources(*, task_id: str, resource_claims: dict[str, object]) -> None:
    """Release resources held by a completed or cancelled task.

    Must be called by the orchestrator after ``task.run()`` returns or
    after ``cancel()`` completes.

    Args:
        task_id: The task releasing resources.
        resource_claims: The same claims dict passed to ``reserve_task_resources``.
    """
    engine_class = str(resource_claims.get("engine_class", ""))
    gpu = bool(resource_claims.get("gpu", False))
    exclusive = bool(resource_claims.get("exclusive", False))
    cap = int(resource_claims.get("cap", 1))
    engine_id = str(resource_claims.get("engine_id", ""))
    # Issue #199: branch on the mode captured at reserve time, never on a
    # fresh read of the toggle. ``None`` means this dict never went through
    # reserve (e.g. the recovery path rebuilds a claims dict); there we
    # release BOTH paths: every ``release()`` is a no-op for a slot this
    # task does not hold, so the superset cannot over-release, and it cannot
    # leak either.
    captured = resource_claims.get(CLASS_ADMISSION_KEY)
    class_admission = True if captured is None else bool(captured)

    # Ships-dark path: when per-engine-class admission was disabled at reserve,
    # a synthesis claim only ever acquired the shared exclusive gate (see
    # reserve), so that is all we release.  Mirrors reserve_task_resources
    # exactly (INV-1).
    if engine_class and not class_admission:
        _exclusive_gate.release(task_id)
        return
    if engine_class and captured is None:
        _exclusive_gate.release(task_id)

    if engine_class:
        # New semaphore path.
        sem = get_engine_semaphore(engine_class, cap)
        sem.release(task_id)
        if engine_id:
            get_engine_id_semaphore(engine_id, cap).release(task_id)
        # Mirrors the reserve-side exemption above: a chapter-admission claim
        # never acquires the global cap gate, so this release is a documented
        # no-op for it (``EngineClassSemaphore.release`` is safe for a
        # task_id that never held a slot) — never a double-free.
        _global_cap_gate.release(task_id)
    else:
        # Legacy path.
        if gpu:
            _gpu_gate.release(task_id)
        if exclusive:
            _exclusive_gate.release(task_id)
