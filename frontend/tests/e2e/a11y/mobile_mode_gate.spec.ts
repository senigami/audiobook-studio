/**
 * Stage-5 gate coverage for the backlog-batch-mobile-mode-and-cleanup plan
 * (task 016) — axe scans for 2 pages this plan actually
 * touched, at light+dark theme. Mirrors the setup/teardown of
 * `tests/e2e/a11y/axe.spec.ts`; both are blocking in CI since #321.
 *
 * Pages chosen (most representative of this plan's actual edits):
 *   - ChapterEditor on a phone in Listen (MobileModeSwitcher, the inspector
 *     sheet, BoothTool responsive pass) — scanned
 *     at a 390px viewport so `useMediaQuery('(max-width: 640px)')` in
 *     `DirectorsConsole/index.tsx` actually engages mobile routing.
 *   - Queue page (tasks 009/011/013: undo toasts, queue-ux-cluster) at
 *     `/queue`, which the Activity page folded into. The Queue items open the
 *     queue slide-out (scanned in axe.spec.ts); its "Show all" opens this page.
 *
 * An axe scan (serious/critical + color-contrast, per doc 07 §4.2 / the a11y-axe
 * CI job) runs per page/theme. The voices page empty state is scanned in
 * axe.spec.ts.
 *
 * Known violations: none (emptied 2026-12-21, #321); every scan is a plain `test`.
 *
 * Re-run command (from repo root, requires a built frontend):
 *   npm -C frontend run build && npx playwright test tests/e2e/a11y/mobile_mode_gate.spec.ts --project=chromium
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const THEMES = ['light', 'dark'] as const;

// Same tag set as axe.spec.ts — serious/critical + color-contrast, not the
// full wcag2aa gate (that remains a future step per doc 07 §4.3).
const AXE_TAGS = ['color-contrast', 'wcag2a', 'wcag2aa'];

const fulfillJson = async (route: import('@playwright/test').Route, payload: unknown) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  });
};

// Same minimal empty-jobs-snapshot reply used by settings-navigation.spec.ts,
// chapter-render.spec.ts, and axe.spec.ts.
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

// ChapterEditor on a phone in Listen (Booth) — mock recipe copied from
// axe.spec.ts's "chapter workspace" target (itself copied from
// chapter-render.spec.ts), scanned at a 390px viewport so DirectorsConsole's
// phone layout (bottom mode bar, inspector sheet) engages. Every mode works on
// a phone since M3 (#544); the chapter's remembered mode is set to Listen.
const setupChapterWorkspacePage = async (page: Page) => {
  const chapterId = 'mobile-gate-chapter-1';
  const projectId = 'mobile-gate-project-1';

  await page.route('**/api/home', route => fulfillJson(route, {
    system_info: { startup_ready: true },
    projects: [{ id: projectId, name: 'Mobile Gate Project' }],
    chapters: [{ id: chapterId, project_id: projectId, title: 'Mobile Gate Chapter' }],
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

  // Predicate, not a glob: the app adds `?project_id=` to this request.
  await page.route(url => url.pathname === `/api/chapters/${chapterId}`, route => fulfillJson(route, {
    id: chapterId,
    project_id: projectId,
    title: 'Mobile Gate Chapter',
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
    id: projectId, name: 'Mobile Gate Project', series: null, author: null,
    speaker_profile_name: null, cover_image_path: null, created_at: 0, updated_at: 0,
  }));
  await page.route(`**/api/projects/${projectId}/chapters`, route => fulfillJson(route, [
    { id: chapterId, project_id: projectId, title: 'Mobile Gate Chapter' },
  ]));
  await page.route('**/api/processing_queue', route => fulfillJson(route, []));

  await mockEmptyJobsWebSocket(page);

  return { chapterId };
};

// Queue page — home shell mocks (same shape as axe.spec.ts's home-page
// target) plus a non-empty processing_queue so GlobalQueue/QueueItem
// (tasks 009/011) render actual rows, not just an empty page.
const setupQueuePage = async (page: Page) => {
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
  await page.route('**/api/processing_queue', route => fulfillJson(route, [
    {
      id: 'queue-item-1',
      project_id: 'mobile-gate-project-1',
      chapter_id: 'mobile-gate-chapter-1',
      chapter_title: 'Mobile Gate Chapter',
      split_part: 0,
      status: 'queued',
      engine: 'xtts',
      created_at: Date.now() / 1000,
    },
  ]));
};

type ScanTarget = {
  name: string;
  viewport?: { width: number; height: number };
  goto: (page: Page) => Promise<void>;
};

const SCAN_TARGETS: ScanTarget[] = [
  {
    name: 'chapter workspace mobile Booth mode',
    viewport: { width: 390, height: 844 },
    goto: async (page) => {
      const { chapterId } = await setupChapterWorkspacePage(page);
      await page.addInitScript((id) => localStorage.setItem(`studio.chapter.${id}.lastTab`, 'booth'), chapterId);
      await page.goto(`/chapter/${chapterId}`);
      await page.locator('[data-testid="directors-console"]').waitFor({ state: 'visible', timeout: 15000 });
      // Scan the loaded script, not the empty shell.
      await page.getByText('Paragraph 1 segment 1.').first().waitFor({ state: 'visible', timeout: 15000 });
    },
  },
  {
    name: 'queue page',
    goto: async (page) => {
      await setupQueuePage(page);
      await page.goto('/queue');
      await page.getByRole('main').getByText('Mobile Gate Chapter').first().waitFor({ state: 'visible', timeout: 15000 });
    },
  },
];

for (const theme of THEMES) {
  test.describe(`Mobile-mode gate — ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      // Set theme preference in localStorage before the app loads, matching
      // axe.spec.ts's approach (avoids a theme-flash affecting the scan).
      await page.addInitScript((t) => {
        localStorage.setItem('studio-theme', t);
      }, theme);
    });

    for (const target of SCAN_TARGETS) {
      // Axe scan: blocking, no known violations.
      test(`${target.name} axe scan [${theme}]`, async ({ page }) => {
        if (target.viewport) {
          await page.setViewportSize(target.viewport);
        }

        await target.goto(page);
        // Pages that mock the socket are scanned only after its snapshot reply landed.
        await jobsSnapshotReplies.get(page);
        await page.waitForLoadState('networkidle');

        const results = await new AxeBuilder({ page })
          .withTags(AXE_TAGS)
          .analyze();

        const violationsToFix = results.violations.filter((v) =>
          v.impact === 'serious' || v.impact === 'critical',
        );

        if (violationsToFix.length > 0) {
          console.warn(
            `[mobile-gate ${theme} — ${target.name}] ${violationsToFix.length} serious/critical violation(s):`,
            violationsToFix.map((v) => ({
              id: v.id,
              impact: v.impact,
              description: v.description,
              nodes: v.nodes.length,
            })),
          );
        }

        expect(violationsToFix).toEqual([]);
      });
    }
  });
}
