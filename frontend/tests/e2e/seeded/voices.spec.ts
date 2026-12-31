import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { appReady, bootSeededBook, setProjectVoice } from './seed';

// Real backend, seeded by seeded_backend.py. No API mocking.
// The Voices page (M4, #547 #548): every voice is listed, a voice whose engine
// is off says so and the banner turns the engine back on, and the open voice
// says how many books use it.

let bookId = '';

const list = (page: Page) => page.getByRole('complementary', { name: 'Voice list' });
const row = (page: Page, name: string) => list(page).getByRole('button', { name: new RegExp(`^${name},`) });
const mixedEnabled = async (request: APIRequestContext) => {
  const engines = (await (await request.get('/api/home')).json()).engines as Array<{ engine_id: string; enabled: boolean }>;
  return engines.find((e) => e.engine_id === 'mixed')?.enabled ?? false;
};

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  bookId = (await bootSeededBook(request)).id;
});

test.afterAll(async ({ request }) => {
  // Leave the shared backend as the other specs expect it.
  await request.put('/api/engines/mixed/settings', { data: { enabled: true } });
  await setProjectVoice(request, bookId, null);
});

test('the open voice says how many books use it', async ({ page, request }) => {
  await setProjectVoice(request, bookId, 'E2E Cora');
  await page.goto('/voices');
  await appReady(page);

  await row(page, 'E2E Cora').click();
  await expect(page).toHaveURL(/\/voices\/[^/]+$/);
  const editor = page.getByTestId('voice-detail');
  await expect(editor.getByRole('heading', { name: 'E2E Cora', level: 2 })).toBeVisible();
  await expect(editor.getByText('Used in 1 book')).toBeVisible();

  await row(page, 'E2E Bram').click();
  await expect(editor.getByRole('heading', { name: 'E2E Bram', level: 2 })).toBeVisible();
  await expect(editor.getByText('Not used in a book yet')).toBeVisible();
});

test('with its engine off, every voice stays listed as "Engine off", and the banner turns the engine back on', async ({ page, request }) => {
  expect((await request.put('/api/engines/mixed/settings', { data: { enabled: false } })).ok()).toBe(true);
  await page.goto('/voices');
  await appReady(page);

  for (const name of ['E2E Aria', 'E2E Bram', 'E2E Cora']) {
    await expect(row(page, name)).toContainText('Engine off');
  }
  const banner = page.getByTestId('voices-blocked-banner');
  await expect(banner).toContainText("3 voices can't speak yet");

  await banner.getByRole('button', { name: /^Turn on / }).click();

  await expect(banner).toHaveCount(0);
  await expect(row(page, 'E2E Cora')).not.toContainText('Engine off');
  expect(await mixedEnabled(request)).toBe(true);
});
