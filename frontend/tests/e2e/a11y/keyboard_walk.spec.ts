/**
 * Keyboard walk: the focus faults a keyboard-only pass through a book found (#610).
 *
 *   1. The hidden manuscript file input takes no Tab stop: Shift+Tab from the visible
 *      Import manuscript button never lands on it.
 *   2. The New chapter source picker is an APG radio group: an arrow key moves focus
 *      and selects in one press.
 *   3. Focus is never left on <body>: closing the queue slide-out with Escape returns it
 *      to Queue Remaining, and Assemble Project moves it into the chapter picker (and
 *      Cancel brings it back).
 *
 * Network is mocked (shellMocks.ts), as in layout_overflow.spec.ts.
 *
 * Re-run command (from frontend/):
 *   npx playwright test tests/e2e/a11y/keyboard_walk.spec.ts --project=chromium
 */

import { expect, test, type Page } from '@playwright/test';
import { CHAPTER_ID, CHAPTER_TITLE, PROJECT_ID, fulfillJson, mockBook, mockShell } from './shellMocks';

/** A short description of the focused element, or "body". */
const focused = (page: Page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return 'body';
  const label = el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || '';
  return `${el.tagName.toLowerCase()}${el.getAttribute('type') ? `[type=${el.getAttribute('type')}]` : ''} ${label}`.trim();
});

test.describe('Keyboard walk (#610)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await mockShell(page);
    await mockBook(page);
    // An unrendered chapter, so Queue Remaining has work to queue.
    await page.route(`**/api/projects/${PROJECT_ID}/chapters`, route => fulfillJson(route, [
      { id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE, audio_status: 'unprocessed' },
    ]));
  });

  test('Contents: the hidden file input takes no Tab stop', async ({ page }) => {
    await page.goto(`/book/${PROJECT_ID}/contents`);
    const importButton = page.getByRole('button', { name: /^Import manuscript, / });
    await expect(importButton).toBeVisible({ timeout: 15000 });

    await importButton.focus();
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).not.toMatch(/^input\[type=file\]/);
    await page.keyboard.press('Tab');
    await expect(importButton).toBeFocused();
  });

  test('New chapter: arrow keys move and select in the source picker', async ({ page }) => {
    await page.goto(`/book/${PROJECT_ID}/contents`);
    await page.getByRole('button', { name: '+ New chapter' }).click();
    const blank = page.getByRole('radio', { name: 'Start blank' });
    await blank.focus();

    await page.keyboard.press('ArrowRight');
    const upload = page.getByRole('radio', { name: 'Upload' });
    await expect(upload).toBeFocused();
    await expect(upload).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('chapter-drop-zone')).toBeVisible();

    await page.keyboard.press('ArrowRight');
    const paste = page.getByRole('radio', { name: 'Paste' });
    await expect(paste).toBeFocused();
    await expect(paste).toHaveAttribute('aria-checked', 'true');
  });

  test('Queue Remaining: Escape on the slide-out returns focus to the button', async ({ page }) => {
    await page.goto(`/book/${PROJECT_ID}/contents`);
    const queueRemaining = page.getByRole('button', { name: 'Queue Remaining' });
    await expect(queueRemaining).toBeEnabled({ timeout: 15000 });

    await queueRemaining.focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Queue' });
    await expect(drawer).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(queueRemaining).toBeFocused();
  });

  test('Publish: Assemble Project moves focus into the chapter picker, Cancel brings it back', async ({ page }) => {
    await page.route(`**/api/projects/${PROJECT_ID}/chapters`, route => fulfillJson(route, [
      { id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE, audio_status: 'done', audio_file_path: 'c.wav', has_wav: true },
    ]));
    await page.goto(`/book/${PROJECT_ID}/publish`);
    const assemble = page.getByRole('button', { name: 'Assemble Project' }).first();
    await expect(assemble).toBeVisible({ timeout: 15000 });

    await assemble.focus();
    await page.keyboard.press('Enter');
    const picker = page.getByRole('region', { name: 'Assembly chapter selection' });
    await expect(picker).toBeVisible();
    await expect(picker.getByRole('button', { name: /Select all rendered/ })).toBeFocused();

    await picker.getByRole('button', { name: 'Cancel' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Assemble Project' }).first()).toBeFocused();
  });
});
