import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { prepareSeededBook, type SeededBook } from './helpers';

// Real backend, seeded by seeded_backend.py. No API mocking.
// Story: a chapter voice override saves, survives a reload, and can be cleared.

let book: SeededBook;
let chapterUrl = '';

// What the server has stored for chapter one, read from the API rather than the page.
async function storedChapterVoice(request: APIRequestContext) {
  const res = await request.get(`/api/chapters/${book.chapters[0].id}`);
  expect(res.ok()).toBe(true);
  return (await res.json()).speaker_profile_name ?? null;
}

const narratorRow = (page: Page) => page.getByTestId('cast-row-narrator');

async function openNarratorSheet(page: Page) {
  await page.getByRole('tab', { name: 'Cast' }).click();
  // Arming the Narrator row reveals its voice button; a second click would disarm.
  if (!(await page.getByTestId('narrator-voice').isVisible())) {
    await narratorRow(page).getByRole('button', { name: /^Narrator/ }).click();
  }
  await page.getByTestId('narrator-voice').click();
  await expect(page.getByRole('dialog', { name: 'Narrator voice' })).toBeVisible();
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  book = await prepareSeededBook(request);
  chapterUrl = `/book/${book.id}/chapter/${book.chapters[0].id}`;
});

test.describe.configure({ mode: 'serial' });

test('a chapter voice override saves to the backend', async ({ page, request }) => {
  expect(await storedChapterVoice(request)).toBeNull();
  await page.goto(chapterUrl);
  await openNarratorSheet(page);

  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().includes(`/api/chapters/${book.chapters[0].id}`),
  );
  await page.getByRole('dialog', { name: 'Narrator voice' }).getByText('E2E Bram', { exact: true }).click();
  expect((await saved).ok()).toBe(true);

  expect(await storedChapterVoice(request)).toBe('E2E Bram');
  // The other chapter is untouched.
  const other = await (await request.get(`/api/chapters/${book.chapters[1].id}`)).json();
  expect(other.speaker_profile_name ?? null).toBeNull();
});

test('the override survives a reload, and clearing it returns to the book default', async ({ page, request }) => {
  await page.goto(chapterUrl);
  await page.getByRole('tab', { name: 'Cast' }).click();
  await expect(narratorRow(page)).toContainText('E2E Bram');

  await page.reload();
  await page.getByRole('tab', { name: 'Cast' }).click();
  await expect(narratorRow(page)).toContainText('E2E Bram');

  await openNarratorSheet(page);
  const cleared = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().includes(`/api/chapters/${book.chapters[0].id}`),
  );
  await page.getByRole('dialog', { name: 'Narrator voice' }).getByText('Use the project voice').click();
  expect((await cleared).ok()).toBe(true);
  expect(await storedChapterVoice(request)).toBeNull();

  await page.reload();
  await page.getByRole('tab', { name: 'Cast' }).click();
  await expect(narratorRow(page)).toContainText('Book default');
  await expect(narratorRow(page)).not.toContainText('E2E Bram');
});
