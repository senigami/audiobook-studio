/**
 * Layout overflow check: no sideways scroll and no clipped toolbar on the main pages.
 *
 * Owner decision 2026-12-24 (#321): this replaces the viewport-by-theme screenshot snapshot
 * spec planned in final_release doc 07 Step 4. Snapshots were slow and brittle; this asserts
 * the two layout faults a snapshot would have caught, with no baselines to maintain.
 *
 * Sizes: phone (390x844), laptop (1024x768) and desktop (1440x900). Themes: light and dark, set through the
 * localStorage key `studio-theme` before the app loads (same as axe.spec.ts).
 *
 * Pages: library, a book (Contents stage), the chapter editor, voices (list and editor),
 * the queue page, settings (General) and engines. Network is mocked with `page.route` and
 * `page.routeWebSocket`; the mock shapes mirror axe.spec.ts and mobile_mode_gate.spec.ts.
 * A test fails if the page makes an API call that has no mock, so every part is drawn.
 * Book and chapter titles are long on purpose so a toolbar that cannot shrink shows up.
 *
 * Assertions per page, size and theme:
 *   1. No horizontal page scroll: the document, `main` and every ancestor of `main` have
 *      scrollWidth <= clientWidth + 1. The app shell clips at its root (`overflow: hidden`),
 *      so checking the document alone would miss content pushed off the right edge.
 *   2. No clipped toolbar or header: every visible control in the window toolbar (the
 *      `banner` landmark) and in the Primary navigation sits fully inside the viewport
 *      horizontally and is not cut off by a clipping ancestor.
 *   3. Named cards keep their text inside their own box (the queue page's Engine
 *      calibration card, #606).
 *
 * Known failures: none.
 *
 * Re-run command (from frontend/, requires a built frontend):
 *   npm run build && npx playwright test tests/e2e/a11y/layout_overflow.spec.ts --project=chromium
 */

import { expect, test, type Page, type Route } from '@playwright/test';

const THEMES = ['light', 'dark'] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  // The queue page's stats rail is narrowest here (#606).
  { name: 'laptop', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

const PROJECT_ID = 'overflow-project-1';
const CHAPTER_ID = 'overflow-chapter-1';
const BOOK_TITLE = 'The Unexpectedly Long Chronicle of the Hollow Crown and the Lighthouse Keeper';
const CHAPTER_TITLE = 'Chapter Twelve: In Which the Keeper Finally Climbs the Northern Stair';

const fulfillJson = async (route: Route, payload: unknown) => {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
};

const mockEmptyJobsWebSocket = async (page: Page) => {
  await page.routeWebSocket('**/ws', ws => {
    ws.onMessage(message => {
      const data = JSON.parse(typeof message === 'string' ? message : message.toString());
      if (data.type === 'jobs_snapshot_request') {
        ws.send(JSON.stringify({ type: 'jobs_snapshot', jobs: [] }));
      }
    });
  });
};

const engine = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  engine_id: id, display_name: name, status: 'ready', verified: true, enabled: true, can_enable: true,
  version: '1.0.0', local: true, cloud: false, network: false, languages: ['en-US'],
  capabilities: [], resource: {}, author: 'Overflow', homepage: '', settings_schema: { properties: {} },
  current_settings: {}, ...over,
});

const project = (id: string, name: string) => ({
  id, name, series: 'The Lighthouse Cycle', series_position: 2, author: 'A. Very Long Author Name',
  speaker_profile_name: null, cover_image_path: null, description: null, created_at: 0, updated_at: 0,
  chapter_count: 1, chapters_rendered_count: 0,
});

const profile = (name: string, speakerId: string, engineId: string) => ({
  name, speaker_id: speakerId, variant_name: 'Default', engine: engineId, is_default: false, is_ready: true,
  has_latent: true, wav_count: 2, speed: 1, preview_url: null, samples: ['1.wav', '2.wav'],
  samples_detailed: [{ name: '1.wav', is_new: false }, { name: '2.wav', is_new: false }],
  is_rebuild_required: false, rebuild_reasons: [], reference_sample: null, voice_asset_id: null,
  test_text: '', settings: {},
});

// One home payload for every page: a book, a chapter, two engines (one off, so the
// voices banner shows), two voices and a TTS server row for the Engines pane.
const mockShell = async (page: Page) => {
  await mockEmptyJobsWebSocket(page);
  const engines = [
    engine('xtts', 'XTTS (Local)'),
    engine('voxtral', 'Voxtral', { enabled: false, status: 'unverified', verified: false, can_enable: false, cloud: true, local: false }),
    engine('mixed', 'Mixed Synthesis', { enabled: false, behavior: { features: ['delegation_only'] } }),
  ];
  await page.route('**/api/home', route => fulfillJson(route, {
    jobs: {}, settings: { safe_mode: true, default_engine: 'xtts' }, engines, paused: false,
    chapters: [{ id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE }],
    narrator_ok: true,
    speaker_profiles: [profile('Aria', 'overflow-aria', 'xtts'), profile('Bram', 'overflow-bram', 'voxtral')],
    speakers: [], projects: [project(PROJECT_ID, BOOK_TITLE)], version: '2.0.0',
    render_stats: { audio_duration_seconds: 3600, word_count: 1234, char_count: 5678, since_timestamp: 0 },
    runtime_services: [{
      id: 'tts_server', label: 'TTS Server', kind: 'tts_server', url: 'http://127.0.0.1:7862', port: 7862,
      healthy: true, status: 'healthy', message: 'Loaded plugins responded successfully.', can_restart: true,
    }],
    system_info: { startup_ready: true, local_url: 'http://127.0.0.1:8123' },
  }));
  await page.route('**/api/engines', route => fulfillJson(route, engines));
  await page.route('**/api/engines/concurrency', route => fulfillJson(route, {
    global_cap: 2, global_safe_max: 4, memory_measurable: true, engines: [],
  }));
  await page.route('**/api/engines/registry', route => fulfillJson(route, [
    { id: 'tts_elevenlabs', name: 'ElevenLabs', summary: 'Cloud voices.', trust_level: 'official',
      repo_url: 'https://github.com/example/elevenlabs.git', tags: ['cloud'] },
  ]));
  await page.route('**/api/settings/tts-api', route => fulfillJson(route, { enabled: false, has_key: false }));
  await page.route('**/api/speakers', route => fulfillJson(route, [
    { id: 'overflow-aria', name: 'Aria', default_profile_name: 'Aria' },
    { id: 'overflow-bram', name: 'Bram', default_profile_name: 'Bram' },
  ]));
  await page.route('**/api/voices/', route => fulfillJson(route, [
    { id: 'overflow-aria', name: 'Aria', is_untagged: false, description: 'A calm narrator.', languages: ['en-US'],
      attributes: { class: 'human', gender: 'feminine', age: 'adult', style: ['warm'] }, tags: ['calm'] },
  ]));
  await page.route('**/api/voices/usage', route => fulfillJson(route, { version: 1, profiles: { Aria: [PROJECT_ID] } }));
  await page.route('**/api/projects', route => fulfillJson(route, [
    project(PROJECT_ID, BOOK_TITLE),
    project('overflow-project-2', 'A Second Book With an Equally Generous Title for the Library Grid'),
  ]));
  await page.route('**/api/system/resources', route => fulfillJson(route, {
    cpu_pct: 42, ram_used_gb: 12.5, ram_total_gb: 32, ram_available_gb: 19.5, vram_used_gb: 6.2, vram_total_gb: 24,
  }));
  // A notice code so the Engines page shows its hardware notice too.
  await page.route('**/api/system/hardware', route => fulfillJson(route, {
    system: 'Linux', machine: 'x86_64', has_nvidia_gpu: false, notice: 'no_gpu',
  }));
  await page.route('**/api/speaker-profiles/*/versions', route => fulfillJson(route, {
    versions: [
      { id: 'v2', created_at: 1766500000, backfilled: false, engine_id: 'xtts', model: 'xtts_v2', test_text: '',
        sample_count: 2, has_artifact: true, is_active: true, artifact_url: null },
      { id: 'v1', created_at: 1766400000, backfilled: true, engine_id: 'xtts', model: 'xtts_v2', test_text: '',
        sample_count: 1, has_artifact: true, is_active: false, artifact_url: null },
    ],
    active_version_id: 'v2',
  }));
  await page.route('**/api/processing_queue', route => fulfillJson(route, [
    { id: 'overflow-queue-1', project_id: PROJECT_ID, chapter_id: CHAPTER_ID, chapter_title: CHAPTER_TITLE,
      split_part: 0, status: 'queued', engine: 'xtts', created_at: Date.now() / 1000 },
  ]));
};

// Book and chapter data for the book page and the chapter editor (shapes from axe.spec.ts).
const mockBook = async (page: Page) => {
  await page.route(url => url.pathname === `/api/chapters/${CHAPTER_ID}`, route => fulfillJson(route, {
    id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE,
    text_content: 'This is some text for s1. This is some text for s2. This is some text for s3.',
  }));
  await page.route(`**/api/chapters/${CHAPTER_ID}/segments`, route => fulfillJson(route, {
    segments: ['s1', 's2', 's3'].map((id, i) => ({
      id, chapter_id: CHAPTER_ID, segment_order: i, text_content: `Paragraph segment ${i + 1}.`, character_id: null,
      speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null,
    })),
  }));
  await page.route(`**/api/chapters/${CHAPTER_ID}/script-view`, route => fulfillJson(route, {
    chapter_id: CHAPTER_ID, base_revision_id: 'rev1',
    paragraphs: [{ id: 'p1', span_ids: ['s1', 's2'] }, { id: 'p2', span_ids: ['s3'] }],
    spans: ['s1', 's2', 's3'].map((id, i) => ({
      id, order_index: i, text: `Paragraph segment ${i + 1}.`, status: 'idle', char_count: 20, sanitized_char_count: 20,
    })),
    render_batches: [
      { id: 'b1', span_ids: ['s1', 's2'], status: 'idle', estimated_work_weight: 40 },
      { id: 'b2', span_ids: ['s3'], status: 'idle', estimated_work_weight: 20 },
    ],
    audio_groups: [],
  }));
  await page.route(new RegExp(`/api/projects/${PROJECT_ID}/characters(\\?.*)?$`), route => fulfillJson(route, []));
  await page.route(`**/api/projects/${PROJECT_ID}/chapters/${CHAPTER_ID}/render_groups`, route => fulfillJson(route, []));
  await page.route(`**/api/projects/${PROJECT_ID}/audiobooks`, route => fulfillJson(route, []));
  await page.route(`**/api/projects/${PROJECT_ID}`, route => fulfillJson(route, project(PROJECT_ID, BOOK_TITLE)));
  await page.route(`**/api/projects/${PROJECT_ID}/chapters`, route => fulfillJson(route, [
    { id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE },
  ]));
};

type Target = {
  name: string;
  goto: (page: Page) => Promise<void>;
  /** Cards whose text must stay inside their own box: a page that clips at its root hides the spill. */
  contained?: string[];
};

const TARGETS: Target[] = [
  {
    name: 'library',
    goto: async (page) => {
      await page.goto('/library');
      await expect(page.getByRole('main').getByText(BOOK_TITLE).first()).toBeVisible({ timeout: 15000 });
    },
  },
  {
    name: 'book (Contents)',
    goto: async (page) => {
      await mockBook(page);
      await page.goto(`/book/${PROJECT_ID}/contents`);
      await expect(page.getByTestId('book-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId(`chapter-table-row-${CHAPTER_ID}`).first()).toBeVisible({ timeout: 15000 });
    },
  },
  {
    name: 'chapter editor',
    goto: async (page) => {
      await mockBook(page);
      await page.goto(`/chapter/${CHAPTER_ID}`);
      await page.getByTestId('directors-console').waitFor({ state: 'visible', timeout: 15000 });
      await expect(page.getByTestId('chapter-toolbar-slot').getByRole('button').first()).toBeVisible({ timeout: 15000 });
    },
  },
  {
    name: 'voices',
    goto: async (page) => {
      await page.goto('/voices/overflow-aria');
      await expect(page.getByRole('heading', { name: 'Aria', level: 2 })).toBeVisible({ timeout: 15000 });
    },
  },
  {
    name: 'queue page',
    goto: async (page) => {
      await page.goto('/queue');
      await expect(page.getByRole('main').getByText(CHAPTER_TITLE).first()).toBeVisible({ timeout: 15000 });
    },
    // The engines carry no calibration, so every row shows "confidence unavailable" (#606).
    contained: ['section[aria-label="Engine calibration"]', '.engine-calibration-row'],
  },
  {
    name: 'settings',
    goto: async (page) => {
      await page.goto('/settings');
      await expect(page.getByRole('heading', { name: 'Appearance', level: 2 })).toBeVisible({ timeout: 15000 });
    },
  },
  {
    name: 'engines',
    goto: async (page) => {
      await page.goto('/engines');
      await expect(page.getByRole('button', { name: 'Get ElevenLabs' })).toBeVisible({ timeout: 15000 });
    },
  },
];

/** Elements, from `main` up to the document, whose content is wider than their box. */
const horizontalOverflow = (page: Page) => page.evaluate(() => {
  const describe = (el: Element) => {
    const testId = el.getAttribute('data-testid');
    return `${el.tagName.toLowerCase()}${testId ? `[data-testid=${testId}]` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
  };
  const offenders: string[] = [];
  const doc = document.scrollingElement ?? document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) {
    offenders.push(`document: scrollWidth ${doc.scrollWidth} > clientWidth ${doc.clientWidth}`);
  }
  for (const main of Array.from(document.querySelectorAll('main'))) {
    for (let el: Element | null = main; el && el !== document.documentElement; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 1) {
        offenders.push(`${describe(el)}: scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
      }
    }
  }
  return offenders;
});

/**
 * Text and elements inside each `selector` box that reach past its edges. Walks every
 * visible descendant and its text, so a nowrap label that runs past the card shows up
 * even when no ancestor scrolls.
 */
const escapedContent = (page: Page, selectors: string[]) => page.evaluate((sels) => {
  const offenders: string[] = [];
  let found = 0;
  for (const sel of sels) {
    for (const box of Array.from(document.querySelectorAll(sel))) {
      found += 1;
      const outer = box.getBoundingClientRect();
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        let rect: DOMRect;
        if (node.nodeType === Node.TEXT_NODE) {
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          rect = range.getBoundingClientRect();
        } else {
          rect = (node as Element).getBoundingClientRect();
        }
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.left < outer.left - 1 || rect.right > outer.right + 1) {
          const label = (node.textContent ?? '').trim().slice(0, 40);
          offenders.push(`${sel}: "${label}" spans ${Math.round(rect.left)}..${Math.round(rect.right)}, card is ${Math.round(outer.left)}..${Math.round(outer.right)}`);
        }
      }
    }
  }
  return { offenders, found };
}, selectors);

/**
 * Visible controls in the window toolbar and the Primary navigation that are cut off:
 * outside the viewport horizontally, or clipped by an ancestor that hides its overflow.
 */
const clippedChrome = (page: Page) => page.evaluate(() => {
  const roots = [
    ...Array.from(document.querySelectorAll('header')).filter(h => !h.closest('main, article, aside, nav, section')),
    ...Array.from(document.querySelectorAll('nav[aria-label="Primary"]')),
  ];
  const viewport = document.documentElement.clientWidth;
  const offenders: string[] = [];
  let checked = 0;
  for (const root of roots) {
    const controls = root.querySelectorAll('button, a[href], [role="tab"], input, select');
    for (const control of Array.from(controls)) {
      const rect = control.getBoundingClientRect();
      const style = getComputedStyle(control);
      if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden') continue;
      checked += 1;
      const name = control.getAttribute('aria-label') || control.textContent?.trim().slice(0, 40) || control.tagName;
      if (rect.left < -1 || rect.right > viewport + 1) {
        offenders.push(`"${name}" spans ${Math.round(rect.left)}..${Math.round(rect.right)}, viewport is ${viewport}`);
        continue;
      }
      for (let el = control.parentElement; el && el !== document.body; el = el.parentElement) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === 'visible') continue;
        const box = el.getBoundingClientRect();
        if (rect.left < box.left - 1 || rect.right > box.right + 1) {
          offenders.push(`"${name}" spans ${Math.round(rect.left)}..${Math.round(rect.right)}, clipped by a box ${Math.round(box.left)}..${Math.round(box.right)} (overflow-x ${ox})`);
          break;
        }
      }
    }
  }
  return { offenders, checked };
});

for (const theme of THEMES) {
  for (const size of SIZES) {
    test.describe(`Layout overflow: ${size.name} ${size.width}x${size.height}, ${theme} theme`, () => {
      test.use({ viewport: { width: size.width, height: size.height } });

      test.beforeEach(async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('studio-theme', t), theme);
        await mockShell(page);
      });

      for (const target of TARGETS) {
        test(`${target.name} has no sideways scroll or clipped toolbar [${size.name} ${theme}]`, async ({ page }) => {
          // An API call with no mock fails, and the part of the page it feeds is never
          // drawn or measured. Collect them so a new gap fails the test instead.
          const unmocked: string[] = [];
          page.on('response', response => {
            const { pathname } = new URL(response.url());
            if (pathname.startsWith('/api/') && !response.ok()) unmocked.push(`${response.status()} ${pathname}`);
          });

          await target.goto(page);
          await page.waitForLoadState('networkidle');
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          // Let the route transition finish so its slide offset is not measured.
          // Finite animations only: spinners and shimmer loop forever.
          await page.waitForFunction(() => document.getAnimations().every(a =>
            a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

          expect(unmocked, 'API calls with no mock').toEqual([]);
          expect(await horizontalOverflow(page), 'content wider than the page').toEqual([]);
          const chrome = await clippedChrome(page);
          // Guard against a vacuous pass: the toolbar must have been found and measured.
          expect(chrome.checked, 'toolbar controls measured').toBeGreaterThan(0);
          expect(chrome.offenders, 'toolbar or navigation controls cut off').toEqual([]);
          if (target.contained) {
            const escaped = await escapedContent(page, target.contained);
            expect(escaped.found, 'contained cards found').toBeGreaterThanOrEqual(target.contained.length);
            expect(escaped.offenders, 'text running past its card').toEqual([]);
          }
        });
      }
    });
  }
}
