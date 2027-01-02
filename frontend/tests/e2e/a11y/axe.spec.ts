/**
 * Accessibility scan — axe-core via @axe-core/playwright
 *
 * Owner decision 2026-06-11: run axe now; visual snapshots later.
 * Owner decision 2026-07-09 set CI to non-blocking while violations were triaged. Release J (#321) fixed
 * them: the known-violations list is empty, no `test.fixme` remains, and the `a11y-axe`
 * job in `.github/workflows/ci.yml` is blocking. A new violation fails the build.
 *
 * Scope: color-contrast + all "serious" and "critical" severity violations.
 * Themes tested: light and dark (set via localStorage key `studio-theme` before navigation
 * so the app's theme initialisation picks it up on load; see frontend/src/utils/theme.ts).
 *
 * Pages scanned: Welcome/home shell (no network mocking — static content, matches CI's
 * unmocked `vite preview` run), the Voices page (empty state, and populated with a list, the
 * open voice's editor and the engine-off banner), and the Chapter Workspace (mocked via
 * `page.route`/`page.routeWebSocket`, with the network-mock recipe defined in this file (and
 * copied into `tests/e2e/a11y/mobile_mode_gate.spec.ts`), populated with real segments so the
 * scan covers actual interactive script-view content, not just an empty shell). The four
 * settings panes (General, Engines, Outside apps, About) are scanned with mocked data, and
 * the queue slide-out is scanned open over the Chapter Workspace.
 * Book Contents / Director's-console-specific chrome is exercised via the same
 * Chapter Workspace route (BookLayout) that page also lands on.
 *
 * Known violations: none (emptied 2026-12-21, #321).
 *
 * Re-run command (from repo root, requires a built frontend + a browser — see "Local/CI run"
 * below for exact steps):
 *   npm -C frontend run build && npx playwright test tests/e2e/a11y/axe.spec.ts --project=chromium
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const THEMES = ['light', 'dark'] as const;

// Axe rule tags that map to "serious" and "critical" severity plus color-contrast.
// We do NOT run the full wcag2aa suite as a gate here — that is a future step.
const AXE_TAGS = ['color-contrast', 'wcag2a', 'wcag2aa'];

const fulfillJson = async (route: import('@playwright/test').Route, payload: unknown) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  });
};

// Reply to jobs_snapshot_request with an empty jobs list; mobile_mode_gate.spec.ts
// carries a copy of this helper.
// Resolves once the mock has answered the app's jobs snapshot request, so a scan never
// runs against a page still waiting on its socket. WebSocketRoute has no `on` (it is
// `onMessage`); with `ws.on` the handler threw, the mock never replied and the scans
// passed anyway (#600). Awaiting the reply makes a dead mock fail the test.
const jobsSnapshotReplies = new WeakMap<Page, Promise<void>>();

const mockEmptyJobsWebSocket = async (page: Page) => {
  let replied!: () => void;
  jobsSnapshotReplies.set(page, new Promise<void>(resolve => { replied = resolve; }));
  await page.routeWebSocket('**/ws', ws => {
    ws.onMessage(message => {
      const data = JSON.parse(typeof message === 'string' ? message : message.toString());
      if (data.type === 'jobs_snapshot_request') {
        ws.send(JSON.stringify({ type: 'jobs_snapshot', jobs: [] }));
        replied();
      }
    });
  });
};

// Voices page — deliberately scanned in its empty-data state (no speakers/profiles) rather
// than a populated fixture: keeps this scan low-risk against upstream shape drift while still
// covering the real page shell, header, and empty-state messaging.
const setupVoicesPage = async (page: Page) => {
  await mockEmptyJobsWebSocket(page);
  await page.route('**/api/home', route => fulfillJson(route, {
    jobs: {},
    settings: {},
    engines: [],
    paused: false,
    chapters: [],
    narrator_ok: true,
    speaker_profiles: [],
    speakers: [],
    projects: [],
    system_info: { startup_ready: true },
  }));
  await page.route('**/api/speakers', route => fulfillJson(route, []));
  await page.route('**/api/voices/', route => fulfillJson(route, []));
  await page.route('**/api/processing_queue', route => fulfillJson(route, []));
};

// Voices page with voices (M4, #547 #548): the list, the open voice's editor, and the
// banner for a voice whose engine is off, so the scan covers rows, capsules, the
// inset form and the banner's fix button.
const setupPopulatedVoicesPage = async (page: Page) => {
  await mockEmptyJobsWebSocket(page);
  const profile = (name: string, speakerId: string, engine: string) => ({
    name, speaker_id: speakerId, variant_name: 'Default', engine, is_default: false, is_ready: true,
    has_latent: true, wav_count: 2, speed: 1, preview_url: null, samples: ['1.wav', '2.wav'],
    samples_detailed: [{ name: '1.wav', is_new: false }, { name: '2.wav', is_new: false }],
    is_rebuild_required: false, rebuild_reasons: [], reference_sample: null, voice_asset_id: null,
    test_text: '', settings: {},
  });
  const engine = (id: string, name: string, enabled: boolean) => ({
    engine_id: id, display_name: name, status: 'ready', verified: true, enabled, can_enable: true,
    version: '1.0.0', local: true, cloud: false, network: false, languages: ['en-US'],
    capabilities: [], resource: {}, author: '', homepage: '',
  });
  await page.route('**/api/home', route => fulfillJson(route, {
    jobs: {},
    settings: {},
    engines: [engine('local', 'Local Engine', true), engine('cloud', 'Cloud Engine', false)],
    paused: false,
    chapters: [],
    narrator_ok: true,
    speaker_profiles: [profile('Aria', 'axe-aria', 'local'), profile('Bram', 'axe-bram', 'cloud')],
    speakers: [],
    projects: [],
    system_info: { startup_ready: true },
  }));
  await page.route('**/api/speakers', route => fulfillJson(route, [
    { id: 'axe-aria', name: 'Aria', default_profile_name: 'Aria' },
    { id: 'axe-bram', name: 'Bram', default_profile_name: 'Bram' },
  ]));
  await page.route('**/api/voices/', route => fulfillJson(route, [
    { id: 'axe-aria', name: 'Aria', is_untagged: false, description: 'A calm narrator.', languages: ['en-US'],
      attributes: { class: 'human', gender: 'feminine', age: 'adult', style: ['warm'] }, tags: ['calm'] },
  ]));
  await page.route('**/api/voices/usage', route => fulfillJson(route, { version: 1, profiles: { Aria: ['axe-book'] } }));
  await page.route('**/api/processing_queue', route => fulfillJson(route, []));
};

// Chapter Workspace: mocks that give this scan real, populated script-view
// content (not an empty/error shell).
const setupChapterWorkspacePage = async (page: Page) => {
  const chapterId = 'axe-chapter-1';
  const projectId = 'axe-project-1';

  await page.route('**/api/home', route => fulfillJson(route, {
    system_info: { startup_ready: true },
    projects: [{ id: projectId, name: 'Axe Test Project' }],
    chapters: [{ id: chapterId, project_id: projectId, title: 'Axe Test Chapter' }],
    jobs: [],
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
    }],
  }));

  // Predicate, not a glob: the app fetches `/api/chapters/:id?project_id=...`, and a
  // glob without the query never matches, which left the editor scanning an empty shell.
  await page.route(url => url.pathname === `/api/chapters/${chapterId}`, route => fulfillJson(route, {
    id: chapterId,
    project_id: projectId,
    title: 'Axe Test Chapter',
    text_content: 'This is some text for s1. This is some text for s2. This is some text for s3.',
  }));

  await page.route(`**/api/chapters/${chapterId}/segments`, route => fulfillJson(route, {
    segments: [
      { id: 's1', chapter_id: chapterId, segment_order: 0, text_content: 'Paragraph 1 segment 1.', character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null },
      { id: 's2', chapter_id: chapterId, segment_order: 1, text_content: 'Paragraph 1 segment 2.', character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null },
      { id: 's3', chapter_id: chapterId, segment_order: 2, text_content: 'Paragraph 2 segment 3.', character_id: null, speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null },
    ],
  }));

  await page.route(`**/api/chapters/${chapterId}/script-view`, route => fulfillJson(route, {
    chapter_id: chapterId,
    base_revision_id: 'rev1',
    paragraphs: [
      { id: 'p1', span_ids: ['s1', 's2'] },
      { id: 'p2', span_ids: ['s3'] },
    ],
    spans: [
      { id: 's1', order_index: 0, text: 'Paragraph 1 segment 1.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
      { id: 's2', order_index: 1, text: 'Paragraph 1 segment 2.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
      { id: 's3', order_index: 2, text: 'Paragraph 2 segment 3.', status: 'idle', char_count: 20, sanitized_char_count: 20 },
    ],
    render_batches: [
      { id: 'b1', span_ids: ['s1', 's2'], status: 'idle', estimated_work_weight: 40 },
      { id: 'b2', span_ids: ['s3'], status: 'idle', estimated_work_weight: 20 },
    ],
    audio_groups: [],
  }));

  await page.route(new RegExp(`/api/projects/${projectId}/characters(\\?.*)?$`), route => fulfillJson(route, []));
  await page.route(`**/api/projects/${projectId}/chapters/${chapterId}/render_groups`, route => fulfillJson(route, []));
  await page.route(`**/api/projects/${projectId}/audiobooks`, route => fulfillJson(route, []));
  await page.route(`**/api/projects/${projectId}`, route => fulfillJson(route, {
    id: projectId, name: 'Axe Test Project', series: null, author: null,
    speaker_profile_name: null, cover_image_path: null, created_at: 0, updated_at: 0,
  }));
  await page.route(`**/api/projects/${projectId}/chapters`, route => fulfillJson(route, [
    { id: chapterId, project_id: projectId, title: 'Axe Test Chapter' },
  ]));
  await page.route('**/api/processing_queue', route => fulfillJson(route, []));

  await mockEmptyJobsWebSocket(page);

  return { chapterId };
};

// Settings panes (General, Engines, Outside apps, About): one engine row in each
// state the Engines pane shows (on and ready, off and never checked, delegation
// only), the "No engine is on" banner off because one engine is on, a registry
// row to add, and the engine server group.
const setupSettingsPanes = async (page: Page) => {
  await mockEmptyJobsWebSocket(page);
  const engine = (id: string, name: string, over: Record<string, unknown>) => ({
    engine_id: id, display_name: name, status: 'ready', verified: true, enabled: false, can_enable: true,
    version: '1.0.1', local: true, cloud: false, network: false, languages: ['en-US'],
    capabilities: [], resource: {}, author: 'Axe', homepage: '', settings_schema: { properties: {} },
    current_settings: {}, ...over,
  });
  const engines = [
    engine('xtts', 'XTTS (Local)', { enabled: true }),
    engine('voxtral', 'Voxtral', { status: 'unverified', verified: false, can_enable: false, cloud: true, local: false }),
    engine('mixed', 'Mixed Synthesis', { behavior: { features: ['delegation_only'] } }),
  ];
  const ttsServer = {
    id: 'tts_server', label: 'TTS Server', kind: 'tts_server', url: 'http://127.0.0.1:7862', port: 7862,
    healthy: true, status: 'healthy', message: 'Loaded plugins responded successfully.', can_restart: true,
  };
  await page.route('**/api/home', route => fulfillJson(route, {
    jobs: {}, settings: { safe_mode: true, default_engine: 'xtts' }, engines, paused: false, chapters: [],
    narrator_ok: true, speaker_profiles: [], speakers: [], projects: [], version: '2.0.0',
    render_stats: { audio_duration_seconds: 3600, word_count: 1234, char_count: 5678, since_timestamp: 0 },
    runtime_services: [ttsServer], system_info: { startup_ready: true, local_url: 'http://127.0.0.1:8123' },
  }));
  await page.route('**/api/engines', route => fulfillJson(route, engines));
  await page.route('**/api/engines/concurrency', route => fulfillJson(route, {
    global_cap: 2, global_safe_max: 4, memory_measurable: true, engines: [],
  }));
  const noUpdates = { status_version: 1, updates: [], checked_at: null, last_check_failed: false };
  await page.route('**/api/engines/updates', route => fulfillJson(route, noUpdates));
  await page.route('**/api/engines/*/usage*', route => fulfillJson(route, { engine_id: 'xtts', usage: null }));
  await page.route('**/api/engines/updates/check', route => fulfillJson(route, { ...noUpdates, downloaded: false }));
  await page.route('**/api/engines/registry', route => fulfillJson(route, [
    { id: 'tts_elevenlabs', name: 'ElevenLabs', summary: 'Cloud voices.', trust_level: 'official',
      repo_url: 'https://github.com/example/elevenlabs.git', tags: ['cloud'] },
  ]));
  await page.route('**/api/settings/tts-api', route => fulfillJson(route, { enabled: false, has_key: false }));
  await page.route('**/api/speakers', route => fulfillJson(route, []));
  await page.route('**/api/processing_queue', route => fulfillJson(route, []));
};

type ScanTarget = {
  name: string;
  goto: (page: Page) => Promise<void>;
  /** Regions left out of the scan, each with a filed issue for its known violation. */
  exclude?: string[];
};

const SCAN_TARGETS: ScanTarget[] = [
  {
    name: 'home page',
    goto: async (page) => {
      await page.goto('/');
    },
  },
  {
    name: 'voices page (empty state)',
    goto: async (page) => {
      await setupVoicesPage(page);
      await page.goto('/voices');
    },
  },
  {
    name: 'voices page (list, editor and engine-off banner)',
    goto: async (page) => {
      await setupPopulatedVoicesPage(page);
      await page.goto('/voices/axe-aria');
      await page.getByTestId('voices-blocked-banner').waitFor({ state: 'visible', timeout: 15000 });
      await expect(page.getByRole('heading', { name: 'Aria', level: 2 })).toBeVisible();
    },
  },
  {
    name: 'New voice dialog',
    goto: async (page) => {
      await setupVoicesPage(page);
      await page.goto('/voices');
      await page.getByRole('button', { name: 'New voice' }).first().click();
      await expect(page.getByRole('dialog', { name: 'Create New Voice' })).toBeVisible();
      await expect(page.getByText(/^Best results:/)).toBeVisible();
    },
  },
  {
    name: 'New book dialog',
    goto: async (page) => {
      await setupVoicesPage(page);
      await page.goto('/library');
      await expect(page.getByTestId('startup-skeleton')).toHaveCount(0);
      await page.getByRole('button', { name: 'New book' }).first().click();
      await expect(page.getByRole('dialog', { name: 'New book' })).toBeVisible();
    },
  },
  {
    name: 'settings: General pane',
    goto: async (page) => {
      await setupSettingsPanes(page);
      await page.goto('/settings');
      await expect(page.getByRole('heading', { name: 'Appearance', level: 2 })).toBeVisible();
    },
  },
  {
    name: 'settings: Engines pane (rows, registry, engine server)',
    goto: async (page) => {
      await setupSettingsPanes(page);
      await page.goto('/engines');
      await expect(page.getByTestId('engine-status-voxtral')).toHaveText('Not checked');
      await expect(page.getByRole('button', { name: 'Get ElevenLabs' })).toBeVisible();
    },
  },
  {
    name: 'settings: Outside apps pane',
    goto: async (page) => {
      await setupSettingsPanes(page);
      await page.goto('/integrations');
      await expect(page.getByRole('heading', { name: 'Documentation', level: 2 })).toBeVisible();
    },
  },
  {
    name: 'settings: About pane',
    goto: async (page) => {
      await setupSettingsPanes(page);
      await page.goto('/settings/about');
      await expect(page.getByRole('heading', { name: 'Production tally', level: 2 })).toBeVisible();
    },
  },
  {
    name: 'chapter workspace (Book Contents / Director\'s console chrome)',
    goto: async (page) => {
      const { chapterId } = await setupChapterWorkspacePage(page);
      await page.goto(`/chapter/${chapterId}`);
      await page.locator('[data-testid="directors-console"]').waitFor({ state: 'visible', timeout: 15000 });
      // Scan the loaded chapter, not the empty editor shell.
      await expect(page.getByLabel('Chapter manuscript text')).toHaveValue(/This is some text for s1/, { timeout: 15000 });
    },
  },
  {
    name: 'chapter workspace Cast mode (script view)',
    goto: async (page) => {
      const { chapterId } = await setupChapterWorkspacePage(page);
      await page.goto(`/chapter/${chapterId}`);
      await page.getByRole('tab', { name: /Cast/ }).click();
      await page.locator('[data-testid="script-span-s1"]').waitFor({ state: 'visible', timeout: 15000 });
    },
  },
  {
    // The queue slide-out over the chapter editor, with a running and a
    // waiting row so the bars and cancel controls are in the scan.
    name: 'queue slide-out over the chapter workspace',
    goto: async (page) => {
      const { chapterId } = await setupChapterWorkspacePage(page);
      const now = Date.now() / 1000;
      await page.route('**/api/processing_queue', route => fulfillJson(route, [
        { id: 'axe-queue-1', project_id: 'axe-project', chapter_id: chapterId, chapter_title: 'Axe Running Chapter',
          split_part: 0, status: 'running', progress: 0.4, engine: 'xtts', created_at: now, started_at: now },
        { id: 'axe-queue-2', project_id: 'axe-project', chapter_id: 'axe-chapter-2', chapter_title: 'Axe Waiting Chapter',
          split_part: 0, status: 'queued', engine: 'xtts', created_at: now },
      ]));
      await page.goto(`/chapter/${chapterId}`);
      await page.locator('[data-testid="directors-console"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: /^Queue/ }).click();
      const drawer = page.getByRole('dialog', { name: 'Queue' });
      await expect(drawer.getByText('Axe Running Chapter')).toBeVisible({ timeout: 15000 });
    },
  },
];

for (const theme of THEMES) {
  test.describe(`Axe scan — ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      // Set theme preference in localStorage before the app loads so theme is
      // applied during React initialisation (avoids a flash that could affect scan).
      await page.addInitScript((t) => {
        localStorage.setItem('studio-theme', t);
      }, theme);
    });

    for (const target of SCAN_TARGETS) {
      test(
        `${target.name} has no serious/critical axe violations [${theme}]`,
        async ({ page }) => {
          await target.goto(page);
          // Pages that mock the socket are scanned only after its snapshot reply landed.
          await jobsSnapshotReplies.get(page);
          // Allow the app to settle (React hydration, theme attribute applied).
          await page.waitForLoadState('networkidle');
          // A panel still fading in reads as low contrast.
          await page.waitForFunction(() => document.getAnimations().every(a =>
            a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));

          let builder = new AxeBuilder({ page }).withTags(AXE_TAGS);
          for (const selector of target.exclude ?? []) builder = builder.exclude(selector);
          const results = await builder
            // Filter to serious and critical only — best-practice/minor are noise at this stage.
            .analyze();

          const violationsToFix = results.violations.filter((v) =>
            v.impact === 'serious' || v.impact === 'critical',
          );

          if (violationsToFix.length > 0) {
            // Log details to help the fixer — visible in Playwright HTML report.
            console.warn(
              `[axe ${theme} — ${target.name}] ${violationsToFix.length} serious/critical violation(s):`,
              violationsToFix.map((v) => ({
                id: v.id,
                impact: v.impact,
                description: v.description,
                nodes: v.nodes.length,
              })),
            );
          }

          expect(violationsToFix).toEqual([]);
        },
      );
    }
  });
}
