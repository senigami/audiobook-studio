# Testing Standards

```
spec_version: 1.0.13
status: active
created: 2026-06-10
updated: 2026-12-27
sources:
  - design-docs/engineering-rules/verification.md
  - pytest.ini
  - conftest.py
  - frontend/tests/
  - design-docs/plans/active/final_release/audits/
```

## Changelog

| Version | Date       | Change |
|---------|------------|--------|
| 1.0.13 | 2026-12-27 | Layout overflow check adds a 768x1024 case: Voices and the queue page fill the window once the sidebar is hidden (#664). |
| 1.0.12 | 2026-12-27 | Correction: layout overflow check covers the laptop size and card text containment. |
| 1.0.11  | 2026-12-24 | Backend: on CPython 3.11 the fixed-/tmp guard also retries `sys.settrace`/`sys.setprofile`, because its Python audit hook let a thread that coverage made install its tracer during another thread's install die before its target ran (#587). E2E: `frontend/tests/e2e/tsconfig.json` type-checks the Playwright specs (`npx tsc -p tests/e2e`, in the `a11y-axe` CI job), and the a11y specs wait for their mocked socket's snapshot reply before scanning (#600) |
| 1.0.10  | 2026-12-24 | Layout overflow check: `frontend/tests/e2e/a11y/layout_overflow.spec.ts` asserts no sideways scroll and no clipped toolbar on the main pages at 390x844 and 1440x900 in light and dark, in the blocking `a11y-axe` CI job. It replaces the viewport-by-theme screenshot snapshot spec (owner decision, #321); there are no screenshot baselines |
| 1.0.9   | 2026-12-24 | Frontend selectors: tests select by role and accessible name first, then by a `data-testid` on the repeated container keyed by the real entity id; never by CSS class or array index. The convention itself is in `design-docs/engineering-rules/frontend-interactions.md` |
| 1.0.8   | 2026-12-23 | R4: a synchronous `getBy*` straight after `fireEvent` is a timing defect; `local/no-sync-query-after-fire-event` is now an error and the existing sites are converted to `findBy*`. Named the two exceptions: transient in-flight state (hold the mock open) and fake timers (query first, or a disable comment with a reason). `findBy*` on an element that already exists does not wait for a state change; that assertion goes in `waitFor` |
| 1.0.7   | 2026-12-23 | Any test file, not only a database, goes under `tmp_path`; the root conftest fails a test that writes to a fixed `/tmp` path (active where the system temp dir is not `/tmp`; CI sets `TMPDIR`). Tests that scan `tts_engines/` cover the bundled engines only (`tests/engines/bundled_engines.py`), and a local install's tests are not collected |
| 1.0.6   | 2026-12-23 | CI runs both on-demand sets as their own steps (backend and frontend jobs), so the import-boundary scans still gate merges |
| 1.0.5   | 2026-12-22 | On-demand sweeps: frontend source/CSS scans live in `frontend/tests/ondemand/`, excluded from the default vitest run; run with `npm run test:ondemand` |
| 1.0.4   | 2026-12-22 | On-demand sweeps: pytest marker `ondemand` is deselected by default (`addopts -m "not ondemand"`); run with `pytest -m ondemand` |
| 1.0.3   | 2026-12-21 | R4: local lint rule `local/no-sync-query-after-fire-event` (frontend/eslint-rules/) warns on a `fireEvent` statement followed directly by a synchronous `getBy*`; existing sites are not yet fixed. Backend tests build DB paths from `tmp_path`, never a fixed `/tmp` file |
| 1.0.2   | 2026-12-08 | R4: note that a first-paint query (`getByRole`) does not wait for async state; assert inside `waitFor`/`findBy*` |
| 1.0.1   | 2026-06-16 | Frontmatter normalized to fenced code block; corrected audit filename `test_audit_queue_jobs.md` → `test_audit_backend_queue_jobs.md` |
| 1.0     | 2026-06-10 | Initial spec, promoted from the repo's rules R1–R4 and the classification rubric in doc 17 |

## Purpose

During the queue debugging effort, tests repeatedly claimed to cover behavior that later broke in production—the tests asserted the wrong thing, mocked away the code under test, or passed vacuously. This spec defines the four binding rules and review vocabulary that prevent false coverage going forward, ensuring tests exercise real observable behavior with realistic production scenarios.

## The Four Rules

### R1 — Revert-check every bug-fix test

**Rule:** Every test that lands alongside a bug fix must fail on the pre-fix code. A reviewer or agent must actually verify this: stash the fix, run the test, confirm it turns red, restore the fix.

**Why:** Tests written after the fix often pass on both correct and buggy code; revert-checking exposes whether the test actually exercises the bug.

**Good example:**
```python
def test_processing_queue_reconciles_db_running_row_when_memory_job_is_done():
    """Regression: DB running row must transition to done when in-memory job is done.
    
    Before fix: DB row stayed 'running' even after in-memory job completed.
    Test was added and fails on pre-fix code (DB row still 'running').
    """
    create_and_enqueue_job(state, "ch1")
    job = get_job(state, job_id)
    mark_done(job)
    
    # After fix, GET /api/queue reconciles DB:
    response = client.get("/api/queue")
    rows = response.json()["processing_queue"]
    assert rows[0]["status"] == "done"  # Would fail before fix
```

**Bad example:**
```python
def test_job_reconciliation():
    # No assertion on what changed; passes even if fix deleted
    result = reconcile()
    assert result is not None
```

---

### R2 — Mock boundaries only

**Rule:** A test may mock only what is *outside* the unit under test (network, clock, filesystem, the TTS engine itself, websocket frame capture at the boundary). Never mock the module the test file is named for, and never mock the internals of the state-store function under test.

**Why:** Mocking the code under test defeats the test; the mock becomes the spec and real bugs hide behind it.

**Good example:**
```python
# tests/api/test_api_queue.py
def test_queue_api():
    """Real queue API, real state, only the orchestrator mocked."""
    with patch("app.orchestration.orchestrator.TaskOrchestrator.submit"):
        response = client.post("/api/queue", json={"chapter_id": "ch1", ...})
        assert response.status_code == 200
        # Real queue code executed; only the job submission boundary mocked
```

**Bad example:**
```python
# tests/db/test_state_jobs.py
def test_put_job_updates_state():
    """Mocks put_job — the very function being tested."""
    with patch("app.db.state_jobs.put_job") as mock_put:
        mock_put.return_value = {"id": "j1"}
        result = put_job(...)
        assert mock_put.called  # Exercises the mock, not the function
```

---

### R3 — Contract-shaped event frames

**Rule:** Frontend live-event tests must build socket frames using the contract types in `frontend/src/api/contracts/liveEvents.ts` and publish through `publishStudioSocketMessage`, ensuring compile-time type safety. Never hand-roll untyped object literals for socket frames the app receives.

**Why:** Type-unsafe frame literals let tests pass with frames the backend never sends, creating false confidence in the frame contract and missing real integration bugs.

**Good example:**
```typescript
// frontend/tests/unit/hooks/useQueueSync.test.tsx
import { StudioQueueEvent } from '@api/contracts/liveEvents';  // Contract type

it('updates queue when item added', async () => {
  const frame: StudioQueueEvent = {
    type: 'queue',
    version: 1,
    data: { added: [{ id: 'j1', ... }], removed: [], updated: [] }
  };
  publishStudioSocketMessage(frame);
  
  await waitFor(() => {
    expect(getByRole('listitem')).toHaveTextContent('j1');
  });
});
```

**Bad example:**
```typescript
it('updates queue when item added', async () => {
  // Untyped literal; compiler doesn't check field names or nesting
  socket.emit('message', {
    type: 'queue',
    data: { added: [{ id: 'j1' }] }
    // Missing 'version', 'removed', 'updated'; test passes anyway
  });
  await waitFor(...);
});
```

---

### R4 — No sleep-based timing

**Rule:** Do not use `setTimeout(n)`, `sleep(n)`, or other wall-clock delays to wait for async behavior. Use vitest fake timers (`vi.useFakeTimers()` + `vi.advanceTimersByTime()`) on the frontend, and explicit synchronization (threading events) in pytest on the backend.

**Why:** Sleep-based tests are slow, flaky (timeout on overloaded CI), and hide real synchronization bugs. Fake timers make timing deterministic and tests run in milliseconds.

**Good example (frontend):**
```typescript
it('resyncs after a short delay so fast jobs do not get stuck in queued state', async () => {
  vi.useFakeTimers();
  
  addProcessingQueue({ chapter_id: 'ch1', ... });
  
  // Fast job completes and calls fetchChapters
  vi.advanceTimersByTime(100);
  
  // Resync fires 100ms later
  vi.advanceTimersByTime(100);
  
  await waitFor(() => {
    expect(mockFetchChapters).toHaveBeenCalledTimes(3); // initial, fast, resync
  });
});
```

**Bad example:**
```typescript
it('resyncs after a short delay', async () => {
  addProcessingQueue(...);
  
  await sleep(200);  // Waits real 200ms; slow, flaky
  
  expect(mockFetchChapters).toHaveBeenCalledTimes(3);
});
```

**Good example (backend pytest):**
```python
def test_job_timeout_recovery():
    """Explicit threading event, no sleep."""
    job_started = threading.Event()
    job_done = threading.Event()
    
    def mock_engine_run(request):
        job_started.set()
        job_done.wait(timeout=1)
        return result
    
    with patch("bridge.synthesize", side_effect=mock_engine_run):
        submit_job(...)
        
        # Wait for engine to start (not a fixed sleep)
        assert job_started.wait(timeout=2)
        
        # Cancel the job
        mark_job_cancelled(job_id)
        job_done.set()
        
        # Verify recovery logic fired
        assert get_job(job_id).status == "cancelled"
```


**Async state after render or click:** A query such as `getByRole('slider')` succeeds on the first paint, before an awaited fetch, decode or rejected promise has set state. Asserting right after it passes on a fast machine and fails under load. Put the assertion that depends on async state inside `waitFor(...)` or use `findBy*`; never add a sleep or raise a timeout.

**Query after an event:** a `fireEvent` statement followed directly by a synchronous `getBy*`/`getAllBy*` query relies on timing, not synchronisation, the same defect class as a sleep. `fireEvent` runs inside `act()`, so state the handler sets before its first `await` is already flushed, but nothing on the page says which case a given line is, and the unsafe ones fail only on a loaded CI runner. Use `await screen.findBy*` (or `await within(el).findBy*`) or `waitFor`. `findBy*` waits only for the element to exist: when the element is already on the page before the event (a list being filtered, a button whose attribute or focus changes), it resolves at once and the assertion after it is as synchronous as before, so put that assertion inside `waitFor`. The local lint rule `local/no-sync-query-after-fire-event` (`frontend/eslint-rules/`) enforces this as an error.

Two cases need more than the swap:
- **Transient in-flight state** (a "Saving..." label, a disabled button while a request runs): hold the mocked request open with a promise the test resolves after asserting, so `findBy*` cannot miss the state.
- **Fake timers:** `findBy*` and `waitFor` stall under `vi.useFakeTimers()`: Testing Library's async wrapper ends on a `setTimeout(0)` it only advances itself when a `jest` global is present, so under vitest the fake clock holds it forever (`vi.useFakeTimers({ shouldAdvanceTime: true })` lets it fire). Query the element before the event when it already exists; otherwise keep the synchronous query with `// eslint-disable-next-line local/no-sync-query-after-fire-event -- <reason>`, naming why the state is synchronous.

**Backend test files and databases:** a fixture builds every file path (databases included) from `tmp_path`, never a fixed path under `/tmp`, so parallel or repeated runs cannot share a file. The root `conftest.py` enforces this with an audit hook (`tests/fixed_tmp_guard.py`): a test fails, listing the paths, when it opens for writing, connects SQLite to, makes a directory in, removes, truncates, renames into, or links into a path under `/tmp` outside the system temp dir. A write during collection or in a wider-scoped fixture fails the next test. The hook only runs where the system temp dir is not `/tmp` itself (macOS, and CI, which sets `TMPDIR` to the runner temp dir). Child processes are not watched. On CPython 3.11 the hook opens a race: `sys.settrace` holds a process-wide "being installed" flag across its audit event, and a thread that coverage makes install its tracer at that moment dies before its target runs. `fixed_tmp_guard.install()` therefore also makes `sys.settrace` and `sys.setprofile` retry once the flag clears (#587); a Python audit hook added anywhere else needs the same retry. A string like `"/tmp/out.wav"` handed to a mock is fine as long as nothing writes it.

**Engine scans:** a test that checks every engine in `tts_engines/` takes the list from `tests/engines/bundled_engines.py` (the `.gitignore` allow-list), not a glob of the folder. Engines installed from the Engines page land in the same folder and are gitignored, so a glob judges whatever the developer has installed. For the same reason the root `conftest.py` does not collect a local install's own `tests/`.


## Frontend selectors

Frontend unit tests and Playwright specs follow the selector convention in `design-docs/engineering-rules/frontend-interactions.md` (Stable selectors for repeated UI):

- Select by role and accessible name first (`getByRole('button', { name: 'More actions for Hollow Crown' })`).
- When the same control renders once per entity, find the entity's container by its `data-testid` (keyed by the real id, such as `queue-item-${job.id}`) and scope with `within(...)`.
- Never select by CSS class, DOM position or array index; they change with styling and sort order and are FRAGILE in the rubric below.

## Layout overflow check

`frontend/tests/e2e/a11y/layout_overflow.spec.ts` replaces screenshot snapshots (owner decision 2026-12-24, #321). It loads the main pages (library, a book, the chapter editor, voices, the queue page, settings, engines) with mocked data at phone (390x844), laptop (1024x768) and desktop (1440x900) sizes in light and dark themes (plus a 768x1024 check that Voices and the queue page fill the window once the sidebar is hidden, #664), and asserts:

- No sideways scroll: the document, `main` and every ancestor of `main` have `scrollWidth <= clientWidth + 1`. The app shell clips at its root, so the document alone would miss content pushed off the right edge.
- No clipped toolbar: every visible control in the window toolbar and the Primary navigation sits inside the viewport horizontally and is not cut off by an ancestor that hides its overflow. The check fails if it measured no controls.
- Contained text, for targets that name cards: each card selector matches, and its text stays inside the card's own box (#606).

It runs in the blocking `a11y-axe` CI job beside the axe specs. A page that overflows is fixed, or listed in the spec header as a known failure with `test.fail` and a filed issue; the assertion is never loosened. A new main page is added to its target list.

---

## On-demand sweeps

Build-time verification sweeps (a real-tool end-to-end run that a mocked test already proves, a scan of the source tree or installed engines) are not regression tests. They carry `@pytest.mark.ondemand` and are deselected by default. A test that guards a fixed bug or a contract stays in the default run, including the one real-ffmpeg assembly smoke test and the bundled-manifest footprint guard (#251).

| Marker | Deselected by | How to run |
|--------|---------------|------------|
| `ondemand` | `addopts = -m "not ondemand"` in `pytest.ini` | `pytest -m ondemand` |
| `frontend/tests/ondemand/` | `exclude` in `frontend/vitest.config.ts` | `npm run test:ondemand` (from `frontend/`) |

CI runs both sets as separate steps in the Backend (Python) and Frontend (React) jobs, so the default local run stays fast while merges are still gated on the scans.

## Classification Rubric

Use this vocabulary when auditing tests:

- **VACUOUS** — Passes regardless of the behavior it names. Smells: no assert on actual output (only "doesn't throw"); asserting a mock was called with the same value the test provided; `assert result is not None` on something that cannot be None; try/except swallowing assertions.

- **MOCKED-OUT** — The code path under test is itself mocked, so the test exercises the mock, not the real code. Smells: patching the function the test name claims to test; frontend tests stubbing the store/hook being verified; fetch mocks that bypass `parseApiResponse` or other parsing logic the test claims to validate.

- **WRONG-SCENARIO** — Asserts a behavior the product doesn't (or shouldn't) have, or sets up state that cannot occur in production (e.g., queue rows in combinations the code never produces). These rot into "the test is the spec now" hazards and miss real bugs when the spec changes.

- **FRAGILE** — Asserts incidental details (exact strings, timing/sleeps, ordering that isn't contractual) so it breaks on harmless changes and trains people to update tests without thinking.

- **REAL** — Sets up a production-plausible scenario, exercises unmocked code under test under realistic conditions, and asserts the externally observable contract. (Sleep-based timing is FRAGILE even if the scenario is otherwise REAL; use fake timers instead.)

**Disposition:**
- VACUOUS/MOCKED-OUT → Rewrite as REAL if the behavior matters, else delete.
- WRONG-SCENARIO → Delete or correct the scenario.
- FRAGILE → Loosen to contractual assertions; replace sleep with fake timers or events.
- REAL → Keep.

---

## Conformance Checklist

When reviewing a new test, verify all five items:

1. **Is it revert-checked?** (R1) If a bug fix lands with it, was the fix stashed and the test confirmed red on pre-fix code?
2. **Are only boundaries mocked?** (R2) The test does not patch the module named in the test filename or the state-store internals of the function under test.
3. **Are frames contract-typed?** (R3 for frontend socket tests) Socket/websocket test frames are built from `liveEvents.ts` types and published via `publishStudioSocketMessage`, not hand-rolled literals.
4. **No sleep-based timing?** (R4) Timing assertions use fake timers or threading events, not `sleep()`/`setTimeout(n)`.
5. **Classify and justify.** Name the classification (VACUOUS/MOCKED-OUT/WRONG-SCENARIO/FRAGILE/REAL) and cite the production scenario it covers (or why it was deleted).

---

## Classification Tables & Audit Records

Test classification tables live under `design-docs/plans/active/final_release/audits/`:
- `test_audit_backend_queue_jobs.md` — Queue/job lifecycle tests (T1)
- `test_audit_progress_segments.md` — Segment/progress tests (T2)
- `test_audit_frontend_components.md` — Frontend websocket/socket tests (T3 scope)
- `test_audit_api_part1.md`, `test_audit_api_part2.md` — API tests (T4)
- `test_audit_backend_misc.md` — Remaining backend suites (T4)

Each table documents the file, test name, classification, action taken (KEEP/DELETE/REWRITE), and notes. Use these tables as the record of audit decisions and reference them in code review.

---

## See Also

- **`conftest.py`** — isolation setup (conftest, timeouts).
- **doc 17** (`design-docs/plans/active/final_release/17_test_quality_audit.md`) — Full audit strategy and priority sequencing.
- **doc 18** (`design-docs/plans/active/final_release/18_canonical_specs.md`) — Spec versioning and conformance conventions.
