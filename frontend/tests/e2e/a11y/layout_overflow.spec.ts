/**
 * Layout overflow check: no sideways scroll and no clipped toolbar on the main pages.
 *
 * Owner decision 2026-12-24 (#321): this replaces the viewport-by-theme screenshot snapshot
 * spec that was planned. Snapshots were slow and brittle; this asserts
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
 * A separate small-window check (768x1024) asserts the page fills the window once the
 * sidebar is hidden: a page that stops short is neither an overflow nor a clip.
 *
 * Known failures: none.
 *
 * Re-run command (from frontend/, requires a built frontend):
 *   npm run build && npx playwright test tests/e2e/a11y/layout_overflow.spec.ts --project=chromium
 */

import { expect, test, type Page } from '@playwright/test';
import { BOOK_TITLE, CHAPTER_ID, CHAPTER_TITLE, PROJECT_ID, mockBook, mockShell } from './shellMocks';

const THEMES = ['light', 'dark'] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  // The queue page's stats rail is narrowest here (#606).
  { name: 'laptop', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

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
  const found: Record<string, number> = {};
  for (const sel of sels) {
    found[sel] = 0;
    for (const box of Array.from(document.querySelectorAll(sel))) {
      found[sel] += 1;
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
            // Every selector must match, so a renamed card cannot pass by matching nothing.
            for (const sel of target.contained) expect(escaped.found[sel], `boxes matching ${sel}`).toBeGreaterThan(0);
            expect(escaped.offenders, 'text running past its card').toEqual([]);
          }
        });
      }
    });
  }
}

test.describe('Small window: 768x1024', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  for (const target of TARGETS.filter(t => ['voices', 'queue page'].includes(t.name))) {
    test(`${target.name} fills the window when the sidebar is hidden`, async ({ page }) => {
      await mockShell(page);
      await target.goto(page);
      await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();
      const box = await page.locator('.shell-column').boundingBox();
      expect([box?.x, box?.width]).toEqual([0, 768]);
    });
  }
});

// Sizes a finger needs, which only a real layout can measure.
test('phone: the Add character form and the voice picker are finger sized', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockShell(page, { previewUrl: '/aria.mp3' });
  await mockBook(page);
  await page.goto(`/book/${PROJECT_ID}/cast`);
  const form = page.locator('.add-character-form');
  await expect(form).toBeVisible({ timeout: 15000 });

  const controls = await form.locator('input, button').evaluateAll((els) => els.map((el) => {
    const box = el.getBoundingClientRect();
    return { name: el.getAttribute('aria-label') || el.textContent || el.tagName, left: box.left, right: box.right, height: box.height };
  }));
  expect(controls.length).toBeGreaterThanOrEqual(4);
  for (const control of controls) {
    expect(control.height, `${control.name} height`).toBeGreaterThanOrEqual(44);
    expect(control.left, `${control.name} left edge`).toBeGreaterThanOrEqual(0);
    expect(control.right, `${control.name} right edge`).toBeLessThanOrEqual(390);
  }

  await form.getByRole('combobox', { name: /^Speaker/ }).click();
  const play = page.locator('.voice-preview-btn').first();
  await expect(play).toBeVisible();
  const box = await play.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);

  // The search row carries the focus mark; the field inside it has none of its own.
  const search = page.locator('.voice-picker__search-input');
  await search.focus();
  await expect(search).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.voice-picker__search')).toHaveCSS('outline-style', 'solid');
});
