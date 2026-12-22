import { test, expect } from '@playwright/test';

// The app appends a query string (?project_id=..., ?chapter_id=...) to these
// requests; a bare glob does not match it, so the mock would never fire.
const chapterUrl = (chapterId: string) => new RegExp(`/api/chapters/${chapterId}(\\?.*)?$`);
const charactersUrl = (projectId: string) => new RegExp(`/api/projects/${projectId}/characters(\\?.*)?$`);

// Script mode uses is-rendering, book mode is-book-rendering.
const RENDERING_CLASS = /\bis-(book-)?rendering\b/;

test('chapter segment rendering highlights correctly', async ({ page }) => {
  const chapterId = 'test-chapter-1';
  const projectId = 'test-project-1';
  const jobId = 'test-job-1';
  
  // Mock API responses
  await page.route('**/api/home', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        system_info: { startup_ready: true },
        projects: [{ id: projectId, name: 'Test Project' }],
        chapters: [{ id: chapterId, project_id: projectId, title: 'Test Chapter' }],
        jobs: [],
        // Without at least one enabled+ready engine, ScriptView's
        // anyEnginesEnabled (scriptViewProgress.ts) is false and the
        // "generate" button stays permanently disabled ("All engines
        // disabled") — this mock was missing entirely, which is what made
        // this test fail before it ever reached any websocket-driven
        // assertion.
        engines: [{
          engine_id: 'xtts',
          display_name: 'XTTS (Local)',
          status: 'ready',
          verified: true,
          enabled: true,
          version: '1.0.0',
          local: true,
          cloud: false,
          network: false,
          languages: ['en'],
          capabilities: [],
          resource: {},
          author: '',
          homepage: '',
        }]
      })
    });
  });

  await page.route(chapterUrl(chapterId), async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: chapterId,
        project_id: projectId,
        title: 'Test Chapter',
        text_content: 'This is some text for s1. This is some text for s2. This is some text for s3.'
      })
    });
  });

  // handleGenerate (useChapterQueue.ts) filters its target ids against THIS
  // segments array (never the script-view spans) to decide which ids are
  // "fresh" (not already processing/pending) before it will optimistically
  // mark anything as generating — without this mock `segments` stays empty
  // and every generate click silently no-ops (freshIds.length === 0).
  await page.route(`**/api/chapters/${chapterId}/segments`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        segments: [
          { id: 's1', chapter_id: chapterId, segment_order: 0, text_content: 'Paragraph 1 segment 1.', character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null },
          { id: 's2', chapter_id: chapterId, segment_order: 1, text_content: 'Paragraph 1 segment 2.', character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null },
          { id: 's3', chapter_id: chapterId, segment_order: 2, text_content: 'Paragraph 2 segment 3.', character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null },
        ],
      })
    });
  });

  await page.route(`**/api/chapters/${chapterId}/script-view`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        chapter_id: chapterId,
        base_revision_id: 'rev1',
        paragraphs: [
          { id: 'p1', span_ids: ['s1', 's2'] },
          { id: 'p2', span_ids: ['s3'] }
        ],
        spans: [
          { id: 's1', order_index: 0, text: 'Paragraph 1 segment 1.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
          { id: 's2', order_index: 1, text: 'Paragraph 1 segment 2.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
          { id: 's3', order_index: 2, text: 'Paragraph 2 segment 3.', status: 'idle', char_count: 20, sanitized_char_count: 20 }
        ],
        render_batches: [
          { id: 'b1', span_ids: ['s1', 's2'], status: 'idle', estimated_work_weight: 40 },
          { id: 'b2', span_ids: ['s3'], status: 'idle', estimated_work_weight: 20 }
        ],
        audio_groups: []
      })
    });
  });

  await page.route(charactersUrl(projectId), async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([])
    });
  });


  await page.route('**/api/processing_queue', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([])
    });
  });

  await page.route('**/api/segments/generate', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ok' })
    });
  });

  // NOTE: there is no handler anywhere in the current frontend for a raw
  // `{type: 'job_updated', ...}` websocket message (grep confirms it) — this
  // test previously simulated job progress with that dead message type. The
  // only currently-live ways to update job state over the mocked socket are
  // (a) a `jobs_snapshot` push (full replace, handled unconditionally by
  // useJobs.ts) or (b) a `studio_event` on a real topic (chapters.progress /
  // segments.progress / queue.items), which is gated on the job already
  // being known. This test uses repeated `jobs_snapshot` pushes — matching
  // the sibling W-PAR test's own documented precedent for "the only
  // currently-live way to seed a job row over the mocked socket".
  let wsClient: any;
  await page.routeWebSocket('**/ws', ws => {
    wsClient = ws;
    ws.on('message', message => {
      const data = JSON.parse(typeof message === 'string' ? message : message.toString());
      if (data.type === 'jobs_snapshot_request') {
        ws.send(JSON.stringify({ type: 'jobs_snapshot', jobs: [] }));
      }
    });
  });

  // Chapters open in Write by default; these spans live in the Cast view.
  await page.addInitScript(id => window.localStorage.setItem(`studio.chapter.${id}.lastTab`, 'cast'), chapterId);
  await page.goto(`/chapter/${chapterId}`);

  // Wait for the span to be present in the DOM
  const s1 = page.locator('[data-testid="script-span-s1"]');
  const s2 = page.locator('[data-testid="script-span-s2"]');
  const s3 = page.locator('[data-testid="script-span-s3"]');

  await expect(s1).toBeVisible({ timeout: 15000 });
  await expect(s1).toHaveAttribute('data-render-status', 'idle');

  // Click generate to trigger optimistic highlights
  await s1.hover();
  await page.locator('[data-testid="generate-span-s1"]').click();

  // Verify optimistic highlights. Before any server/websocket confirmation
  // arrives, this is the client-side-only optimistic state (useChapterQueue's
  // generatingSegmentIds) — "rendering" is reserved for a server-confirmed
  // active segment (W-PAR 006's active_segments_map / active_segment_id),
  // which doesn't exist yet at this point.
  await expect(s1).toHaveAttribute('data-render-status', 'pending');
  await expect(s2).toHaveAttribute('data-render-status', 'pending');

  // Start the job: push a full jobs_snapshot introducing the now-running job
  // with s1 as the active (server-confirmed) segment.
  await wsClient.send(JSON.stringify({
    type: 'jobs_snapshot',
    jobs: [{
      id: jobId,
      engine: 'xtts',
      status: 'running',
      project_id: projectId,
      chapter_id: chapterId,
      segment_ids: ['s1', 's2', 's3'],
      active_segment_id: 's1',
      active_segments_map: { s1: { phase: 'rendering', progress: 0.1, eta_seconds: null } },
      progress: 0.1,
      created_at: Date.now() / 1000,
      has_segment_support: true,
    }],
  }));

  await expect(s1).toHaveAttribute('data-render-status', 'rendering');
  await expect(s2).toHaveAttribute('data-render-status', 'rendering');
  await expect(s3).toHaveAttribute('data-render-status', 'queued');
  // The visible highlight comes from the class, which ScriptView picks separately from the attribute.
  await expect(s1).toHaveClass(RENDERING_CLASS);
  await expect(s3).not.toHaveClass(RENDERING_CLASS);

  // Move to next segment (next batch): a fresh jobs_snapshot push moving the
  // active segment (and active_segments_map entry) from s1 to s3.
  await wsClient.send(JSON.stringify({
    type: 'jobs_snapshot',
    jobs: [{
      id: jobId,
      engine: 'xtts',
      status: 'running',
      project_id: projectId,
      chapter_id: chapterId,
      segment_ids: ['s1', 's2', 's3'],
      active_segment_id: 's3',
      active_segments_map: { s3: { phase: 'rendering', progress: 0.1, eta_seconds: null } },
      progress: 0.7,
      created_at: Date.now() / 1000,
      has_segment_support: true,
    }],
  }));

  // Regression check: s1 and s2 must lose highlights even if they were optimistically added
  await expect(s1).not.toHaveAttribute('data-render-status', 'rendering');
  await expect(s2).not.toHaveAttribute('data-render-status', 'rendering');
  await expect(s3).toHaveAttribute('data-render-status', 'rendering');
  await expect(s1).not.toHaveClass(RENDERING_CLASS);
  await expect(s3).toHaveClass(RENDERING_CLASS);
});

test('W-PAR concurrent fan-out: active_segments_map highlights multiple non-adjacent segments simultaneously', async ({ page }) => {
  // Escaped-defect regression pin (2026-07-05): this is the actual W-PAR
  // Phase 1 visual-check criterion ("multiple segment bars advance
  // simultaneously, not one at a time") simulated end-to-end against the
  // REAL running app, with only the network/websocket boundary mocked
  // (Playwright page.route / page.routeWebSocket) — no real backend, no real
  // TTS synthesis, but every frontend code path (studioSocketBus ->
  // liveEventAuditStore -> useJobs -> useStudioChapter -> ScriptView DOM) is
  // real. This is the "can I simulate the whole thing and just look at it"
  // verification a live TTS render can't give cheaply.
  const chapterId = 'test-chapter-2';
  const projectId = 'test-project-2';
  const jobId = 'test-job-2';

  await page.route('**/api/home', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        system_info: { startup_ready: true },
        projects: [{ id: projectId, name: 'Test Project' }],
        chapters: [{ id: chapterId, project_id: projectId, title: 'Test Chapter' }],
        jobs: []
      })
    });
  });

  await page.route(chapterUrl(chapterId), async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: chapterId,
        project_id: projectId,
        title: 'Test Chapter',
        text_content: 'This is some text for s1. This is some text for s2. This is some text for s3.'
      })
    });
  });

  // Three single-span render batches, so the two active segments (s1, s3) are
  // separate concurrent children with an idle batch (s2) between them.
  await page.route(`**/api/chapters/${chapterId}/script-view`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        chapter_id: chapterId,
        base_revision_id: 'rev1',
        paragraphs: [
          { id: 'p1', span_ids: ['s1', 's2'] },
          { id: 'p2', span_ids: ['s3'] }
        ],
        spans: [
          { id: 's1', order_index: 0, text: 'Paragraph 1 segment 1.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
          { id: 's2', order_index: 1, text: 'Paragraph 1 segment 2.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
          { id: 's3', order_index: 2, text: 'Paragraph 2 segment 3.', status: 'idle', char_count: 20, sanitized_char_count: 20 }
        ],
        render_batches: [
          { id: 'b1', span_ids: ['s1'], status: 'idle', estimated_work_weight: 20 },
          { id: 'b2', span_ids: ['s2'], status: 'idle', estimated_work_weight: 20 },
          { id: 'b3', span_ids: ['s3'], status: 'idle', estimated_work_weight: 20 }
        ],
        audio_groups: []
      })
    });
  });

  await page.route(charactersUrl(projectId), async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  // fetchSegments sits in the same Promise.all as the characters and
  // script-view fetches; left unmocked it rejects and the span list never loads.
  await page.route(`**/api/chapters/${chapterId}/segments`, async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ segments: [] }) });
  });
  await page.route(`**/api/projects/${projectId}/chapters/${chapterId}/render_groups`, async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  await page.route(`**/api/projects/${projectId}/audiobooks`, async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  // useBookData.ts's Promise.all also fetches the bare project + its chapter
  // list directly (api.fetchProject / api.fetchChapters) — missing from the
  // original test in this file too; an uncaught "Project not found" error
  // here doesn't visibly break rendering but it's worth not leaving latent.
  await page.route(`**/api/projects/${projectId}`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: projectId, name: 'Test Project', series: null, author: null, speaker_profile_name: null, cover_image_path: null, created_at: 0, updated_at: 0 }),
    });
  });
  await page.route(`**/api/projects/${projectId}/chapters`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: chapterId, project_id: projectId, title: 'Test Chapter' }]),
    });
  });
  await page.route('**/api/processing_queue', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });

  // NOTE: the OTHER test in this file establishes its job via a raw
  // `{type: 'job_updated', ...}` websocket message — there is no handler for
  // that message type anywhere in the current frontend (grep confirms it;
  // that test is stale against an old wire protocol, pre-existing/unrelated
  // to this fix). The only currently-live way to seed a job row over the
  // mocked socket is a `jobs_snapshot` reply, so this test uses that instead.
  const jobsSnapshotMessage = JSON.stringify({
    type: 'jobs_snapshot',
    jobs: [{
      id: jobId,
      engine: 'xtts',
      status: 'running',
      project_id: projectId,
      chapter_id: chapterId,
      segment_ids: ['s1', 's2', 's3'],
      progress: 0.1,
      created_at: Date.now() / 1000,
      has_segment_support: true,
    }],
  });

  let wsClient: any;
  await page.routeWebSocket('**/ws', ws => {
    wsClient = ws;
    // Push proactively on connect (a real backend can do this too, not just
    // reply to a snapshot request) AND still answer an explicit request —
    // sidesteps needing to prove exactly when/whether the client's own
    // request fires, which isn't what this test is trying to verify.
    ws.send(jobsSnapshotMessage);
    ws.on('message', message => {
      const data = JSON.parse(typeof message === 'string' ? message : message.toString());
      if (data.type === 'jobs_snapshot_request') {
        ws.send(jobsSnapshotMessage);
      }
    });
  });

  // Chapters open in Write by default; these spans live in the Cast view.
  await page.addInitScript(id => window.localStorage.setItem(`studio.chapter.${id}.lastTab`, 'cast'), chapterId);
  await page.goto(`/chapter/${chapterId}`);

  const s1 = page.locator('[data-testid="script-span-s1"]');
  const s3 = page.locator('[data-testid="script-span-s3"]');
  await expect(s1).toBeVisible({ timeout: 15000 });
  // No explicit wait needed here: the jobs_snapshot was pushed the instant
  // the mocked connection opened (early in page load), well before the
  // slower REST round-trip that gates s1's visibility above resolves.

  // The actual fix under test: a real backend now emits active_segments_map
  // on the chapters.progress topic (the "delivery leg", build_chapter_progress_event
  // + ws.py), populated event-driven per child tick (_on_child_segment_tick) —
  // simulate exactly that frame shape (app.api.contracts.events.build_studio_event).
  await wsClient.send(JSON.stringify({
    type: 'studio_event',
    version: 1,
    topic: 'chapters.progress',
    eventKind: 'chapter_progress',
    source: 'e2e-sim',
    emittedAt: Date.now() / 1000,
    pluginId: null,
    ids: { projectId, chapterId, jobId, segmentId: null },
    payload: {
      status: 'running',
      progress: 0.4,
      groupedProgress: 0.4,
      etaSeconds: null,
      message: null,
      reasonCode: null,
      renderGroupCount: 2,
      completedRenderGroups: 0,
      hasSegmentSupport: true,
      confidence: 1.0,
      active_segments_map: {
        s1: { phase: 'rendering', progress: 0.4, eta_seconds: 12 },
        s3: { phase: 'rendering', progress: 0.2, eta_seconds: 20 },
      },
    },
  }));

  // The actual W-PAR Phase 1 visual-check criterion: TWO non-adjacent
  // segments (different render batches — genuinely separate concurrent
  // children, not one entry's batch-sibling expansion) rendering AT THE
  // SAME TIME, not one-at-a-time.
  // s2 sits between them in its own batch and is NOT in the map: it must stay
  // queued. Only a true N-way fan-out lights s1 and s3 without s2.
  await expect.poll(() => page.evaluate(() => ['s1', 's2', 's3'].map(id =>
    document.querySelector(`[data-testid="script-span-${id}"]`)?.getAttribute('data-render-status')
  ))).toEqual(['rendering', 'queued', 'rendering']);

  // ---------------------------------------------------------------------
  // Animated per-segment text fill (H5, progress-presentation.md 1.10.0,
  // owner report 2026-07-06): with the LAST frame above held constant (no
  // further websocket traffic), each rendering segment's lit-letter fill
  // must KEEP ADVANCING — the per-id interpolation lanes
  // (useAnimatedSegmentProgress) tick at 250 ms between real frames. Before
  // the fix, the fill fed raw map values and froze here until the next
  // frame, then jumped ("jumping between percents, not animating").
  //
  // Real browser, real timers: expect.poll (waitFor-style, no fixed sleeps)
  // samples the DOM until the count exceeds the previous sample — done
  // TWICE per segment, so this proves repeated intermediate motion, not one
  // eventually-correct end state.
  // ---------------------------------------------------------------------
  const litCount = (locator: ReturnType<typeof page.locator>) =>
    locator.locator('.script-progress-letter.is-lit').count();

  const s1Initial = await litCount(s1);
  const s3Initial = await litCount(s3);

  await expect
    .poll(() => litCount(s1), { timeout: 5000, message: 's1 lit fill must advance with no new frames (interpolation tick 1)' })
    .toBeGreaterThan(s1Initial);
  const s1Mid = await litCount(s1);
  await expect
    .poll(() => litCount(s1), { timeout: 5000, message: 's1 lit fill must advance AGAIN with no new frames (interpolation tick 2)' })
    .toBeGreaterThan(s1Mid);

  // The sibling segment animates independently on its own lane (own id, own
  // eta) — concurrently with s1, driven by the same held frame.
  await expect
    .poll(() => litCount(s3), { timeout: 5000, message: 's3 lit fill must advance independently of s1' })
    .toBeGreaterThan(s3Initial);
  const s3Mid = await litCount(s3);
  await expect
    .poll(() => litCount(s3), { timeout: 5000, message: 's3 lit fill must advance AGAIN with no new frames' })
    .toBeGreaterThan(s3Mid);
});
