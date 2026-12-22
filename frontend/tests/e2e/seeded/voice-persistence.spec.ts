import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Real backend, seeded by seeded_backend.py. No API mocking.
// Story 1: a voice saves. Story 2: a saved voice survives a reload.
// Queue-flow, chapter-override and cross-page stories are tracked in #78.

let detailsUrl = '';
let projectApi = '';

// What the server has stored, read straight from the API rather than the page.
async function storedVoice(request: APIRequestContext) {
  const res = await request.get(projectApi);
  expect(res.ok()).toBe(true);
  return (await res.json()).speaker_profile_name ?? null;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  // The app shows its startup skeleton until the TTS Server reports ready.
  await expect
    .poll(async () => (await (await request.get('/api/home')).json()).system_info?.startup_ready, {
      timeout: 90_000,
    })
    .toBe(true);
  // Setup, not under test: the bundled Mixed engine needs no model, so verify and
  // enable it. Voices are only selectable while their engine is ready and enabled.
  expect((await request.post('/api/engines/mixed/verify')).ok()).toBe(true);
  expect((await request.put('/api/engines/mixed/settings', { data: { enabled: true } })).ok()).toBe(true);

  const projects = await (await request.get('/api/projects')).json();
  const book = projects.find((p: { name: string }) => p.name === 'E2E Voice Book');
  expect(book, 'seeded project exists').toBeTruthy();
  detailsUrl = `/project/${book.id}/details`;
  projectApi = `/api/projects/${book.id}`;
});

const picker = (page: Page) => page.getByRole('combobox').first();

async function choose(page: Page, label: string | RegExp) {
  await picker(page).click();
  await page.getByRole('option', { name: label, exact: typeof label === 'string' }).click();
}

test.describe.configure({ mode: 'serial' });

test('a project voice saves to the backend', async ({ page, request }) => {
  expect(await storedVoice(request)).toBeNull();
  await page.goto(detailsUrl);
  // Hydration can take longer than the 5s default right after a cold boot.
  await expect(picker(page)).toBeVisible({ timeout: 20_000 });

  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && /\/api\/projects\//.test(r.url()),
  );
  await choose(page, 'E2E Bram');
  expect((await saved).ok()).toBe(true);
  await expect(picker(page)).toContainText('E2E Bram');
  expect(await storedVoice(request)).toBe('E2E Bram');
});

test('a saved project voice survives a reload, and so does going back to default', async ({ page, request }) => {
  await page.goto(detailsUrl);
  await expect(picker(page)).toContainText('E2E Bram');

  await page.reload();
  await expect(picker(page)).toContainText('E2E Bram');

  const cleared = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && /\/api\/projects\//.test(r.url()),
  );
  await choose(page, /^Default Speaker/);
  expect((await cleared).ok()).toBe(true);

  expect(await storedVoice(request)).toBeNull();

  await page.reload();
  await expect(picker(page)).toContainText(/^Default Speaker/);
  await expect(picker(page)).not.toContainText('E2E Bram');
});
