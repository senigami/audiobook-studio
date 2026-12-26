import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { appReady, bootSeededBook, setProjectVoice, storedProjectVoice } from './seed';

// Real backend, seeded by seeded_backend.py. No API mocking.
// Story 1: a voice saves. Story 2: a saved voice survives a reload.
// Chapter override, queue, blocked-state and cross-page stories: workflows.spec.ts.

let castUrl = '';
let bookId = '';

const storedVoice = (request: APIRequestContext) => storedProjectVoice(request, bookId);

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  bookId = (await bootSeededBook(request)).id;
  // The project voice is the narrator row on the Cast stage (the old details
  // screen was retired in #501).
  castUrl = `/book/${bookId}/cast`;
  // A CI retry reruns the whole file on the same backend, so start from no voice
  // even if a failed attempt left one set.
  await setProjectVoice(request, bookId, null);
});

const picker = (page: Page) => page.getByLabel('Narrator default voice').getByRole('combobox');

// An option's name is its title, then its subtitle when it has one ("E2E Bram, Male").
async function choose(page: Page, label: RegExp) {
  await picker(page).click();
  await page.getByRole('option', { name: label }).click();
}

test.describe.configure({ mode: 'serial' });

test('a project voice saves to the backend', async ({ page, request }) => {
  expect(await storedVoice(request)).toBeNull();
  await page.goto(castUrl);
  await appReady(page);
  await expect(picker(page)).toBeVisible();

  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && /\/api\/projects\//.test(r.url()),
  );
  await choose(page, /^E2E Bram(,|$)/);
  expect((await saved).ok()).toBe(true);
  await expect(picker(page)).toContainText('E2E Bram');
  expect(await storedVoice(request)).toBe('E2E Bram');
});

test('a saved project voice survives a reload, and so does going back to default', async ({ page, request }) => {
  await page.goto(castUrl);
  await appReady(page);
  await expect(picker(page)).toContainText('E2E Bram');

  await page.reload();

  await appReady(page);
  await expect(picker(page)).toContainText('E2E Bram');

  const cleared = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && /\/api\/projects\//.test(r.url()),
  );
  await choose(page, /^Default Speaker/);
  expect((await cleared).ok()).toBe(true);

  expect(await storedVoice(request)).toBeNull();

  await page.reload();

  await appReady(page);
  // The narrator row's subtitle names the voice it reads in.
  await expect(picker(page)).toContainText(/Default Speaker/);
  await expect(picker(page)).not.toContainText('E2E Bram');
});
