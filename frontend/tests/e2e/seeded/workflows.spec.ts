import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  appReady,
  bootSeededBook,
  formFields,
  setChapterVoice,
  setProjectVoice,
  storedChapter,
  storedProjectVoice,
  waitForPut,
  waitUntilQueueable,
  type SeededBook,
} from './seed';

// Real backend, seeded by seeded_backend.py. No API mocking. The core workflows
// beyond the project-voice stories in voice-persistence.spec.ts:
// a chapter voice override, queueing from Contents and the chapter page, the
// blocked state, and voice state across navigation and reload.
//
// E2E Cora is the one seeded voice on a ready engine (Mixed). The orchestrator is
// paused for the whole file, so a queued chapter stays queued and nothing renders.

let book: SeededBook;
let one = '';
let two = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  book = await bootSeededBook(request);
  one = book.chapters['Chapter One'];
  two = book.chapters['Chapter Two'];
  expect((await request.post('/api/generation/pause')).ok()).toBe(true);
  await waitUntilQueueable(request, book, two, 'E2E Cora');
});

async function resetChapter(request: APIRequestContext, chapterId: string) {
  // Per-chapter cancel marks its queue rows cancelled and puts a processing audio_status back to unprocessed.
  expect((await request.post(`/api/chapters/${chapterId}/cancel`)).ok()).toBe(true);
  await setChapterVoice(request, chapterId, null);
}

test.afterEach(async ({ request }) => {
  await resetChapter(request, one);
  await resetChapter(request, two);
  await setProjectVoice(request, book.id, null);
});

test.afterAll(async ({ request }) => {
  await request.post('/api/generation/resume');
});

const chapterUrl = (chapterId: string) => `/book/${book.id}/chapter/${chapterId}`;

/** The chapter page opens on whichever mode it last used; voice controls live in Cast. */
async function castMode(page: Page) {
  const tab = page.getByRole('tablist', { name: 'Chapter editor modes' }).getByRole('tab', { name: 'Cast' });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}
// The book voice is set on the Cast stage's narrator row; chapters are listed on
// Contents (the old project details screen was retired in #501).
const castUrl = () => `/book/${book.id}/cast`;
const contentsUrl = () => `/book/${book.id}/contents`;
const bookVoicePicker = (page: Page) => page.getByLabel('Narrator default voice').getByRole('combobox');
const narratorRow = (page: Page) => page.getByTestId('cast-row-narrator');

async function chooseBookVoice(page: Page, name: string) {
  await page.goto(castUrl());
  await appReady(page);
  const saved = waitForPut(page, /^\/api\/projects\//);
  await bookVoicePicker(page).click();
  // An option's name is its title, then its subtitle when it has one.
  await page.getByRole('option', { name: new RegExp(`^${name}(,|$)`) }).click();
  expect((await saved).ok()).toBe(true);
}

async function openChapterFromContents(page: Page, title: string) {
  await page.goto(contentsUrl());
  await appReady(page);
  await page.locator('[data-testid^="chapter-table-row-"]').filter({ hasText: title }).click();
  await appReady(page);
}

async function expectAccepted(req: import('@playwright/test').Request) {
  const res = await req.response();
  expect(res, 'queue request got a response').toBeTruthy();
  expect(res!.ok(), `queue request refused: ${await res!.text()}`).toBe(true);
}

async function openNarratorSheet(page: Page) {
  await narratorRow(page).getByRole('button', { name: /^Narrator/ }).click();
  await page.getByTestId('narrator-voice').click();
  const sheet = page.getByTestId('add-voice-sheet');
  await expect(sheet.getByRole('heading', { name: 'Narrator voice' })).toBeVisible();
  return sheet;
}

const queuePost = (page: Page) =>
  page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/processing_queue');

test('a chapter voice override survives a reload, and so does going back to the book default', async ({ page, request }) => {
  await setProjectVoice(request, book.id, 'E2E Cora');
  await page.goto(chapterUrl(two));
  await appReady(page);
  await castMode(page);
  await expect(narratorRow(page)).toContainText('Book default · E2E Cora');

  let sheet = await openNarratorSheet(page);
  let saved = waitForPut(page, new RegExp(`^/api/chapters/${two}$`));
  await sheet.getByRole('option', { name: /^E2E Aria/ }).click();
  expect((await saved).ok()).toBe(true);
  expect((await storedChapter(request, book.id, two)).speaker_profile_name).toBe('E2E Aria');

  await page.reload();

  await appReady(page);
  await expect(narratorRow(page)).toContainText('Chapter voice · E2E Aria');

  sheet = await openNarratorSheet(page);
  saved = waitForPut(page, new RegExp(`^/api/chapters/${two}$`));
  await sheet.getByRole('option', { name: /^Book default/ }).click();
  expect((await saved).ok()).toBe(true);
  expect((await storedChapter(request, book.id, two)).speaker_profile_name).toBeNull();

  await page.reload();

  await appReady(page);
  await expect(narratorRow(page)).toContainText('Book default · E2E Cora');
  await expect(narratorRow(page)).not.toContainText('E2E Aria');
  // The override never leaked into the project voice.
  expect(await storedProjectVoice(request, book.id)).toBe('E2E Cora');
});

test('queueing from Contents renders with the book voice and shows Queued without a reload', async ({ page, request }) => {
  await chooseBookVoice(page, 'E2E Cora');

  await page.goto(contentsUrl());
  await appReady(page);
  const row = page.getByTestId(`chapter-table-row-${one}`);
  const sent = queuePost(page);
  await row.getByRole('button', { name: 'More actions for Chapter One' }).click();
  await page.getByRole('button', { name: 'Render chapter' }).click();
  const request_ = await sent;
  // Contents sends no voice; the server resolves the book voice (Cora, on Mixed).
  expect(formFields(request_.postData())).toMatchObject({ project_id: book.id, chapter_id: one });
  await expectAccepted(request_);

  // No reload: the row picks up the queued state itself.
  await expect(row).toContainText(/queued/i);

  const queue = await (await request.get('/api/processing_queue')).json();
  expect(queue.filter((j: { chapter_id: string; status: string }) => j.chapter_id === one && j.status !== 'cancelled')).toEqual([
    // Paused admission parks the job; it is waiting, never started.
    expect.objectContaining({ engine: 'mixed', started_at: null, status: expect.stringMatching(/^(queued|waiting_for_resources)$/) }),
  ]);
});

test('queueing from the chapter page uses the effective voice: the override, else the book voice', async ({ page, request }) => {
  await setProjectVoice(request, book.id, 'E2E Cora');
  await page.goto(chapterUrl(two));
  await appReady(page);
  await castMode(page);
  await expect(narratorRow(page)).toContainText('Book default · E2E Cora');
  const render = page.getByTestId('render-chapter');
  await expect(render).toHaveText('Render chapter');

  let sent = queuePost(page);
  await render.click();
  let req = await sent;
  expect(formFields(req.postData())).toMatchObject({ chapter_id: two, speaker_profile: 'E2E Cora' });
  await expectAccepted(req);
  await expect(page.getByText('Queued. Keep this page open to watch progress.')).toBeVisible();
  await expect.poll(async () => (await storedChapter(request, book.id, two)).audio_status).toBe('processing');

  // A chapter override wins over the book voice.
  await resetChapter(request, two);
  await setProjectVoice(request, book.id, null);
  await setChapterVoice(request, two, 'E2E Cora');
  await page.reload();
  await appReady(page);
  await expect(narratorRow(page)).toContainText('Chapter voice · E2E Cora');
  sent = queuePost(page);
  await render.click();
  req = await sent;
  expect(formFields(req.postData())).toMatchObject({ chapter_id: two, speaker_profile: 'E2E Cora' });
  await expectAccepted(req);
});

test('the chapter page blocks rendering with a voice whose engine is unavailable', async ({ page, request }) => {
  // Bram names no engine. As the book voice he blocks render: the button keeps
  // its name and the banner above the text says why, with the Engines fix.
  await setProjectVoice(request, book.id, 'E2E Bram');
  await page.goto(chapterUrl(two));
  await appReady(page);
  await castMode(page);
  await expect(narratorRow(page)).toContainText('Book default · E2E Bram');
  const banner = page.getByTestId('render-blocked-banner');
  await expect(banner).toContainText('Can’t render yet');
  await expect(banner.getByRole('button', { name: 'Open Engines' })).toBeVisible();
  const render = page.getByTestId('render-chapter');
  await expect(render).toHaveText('Render chapter');
  await expect(render).toBeDisabled();

  // As a chapter override he blocks render too, though the book voice is ready.
  await setProjectVoice(request, book.id, 'E2E Cora');
  await setChapterVoice(request, two, 'E2E Bram');
  await page.reload();
  await appReady(page);
  await expect(narratorRow(page)).toContainText('Chapter voice · E2E Bram');
  await expect(banner).toBeVisible();
  await expect(render).toHaveText('Render chapter');
  await expect(render).toBeDisabled();

  // Back on the ready book voice, render is offered again.
  await setChapterVoice(request, two, null);
  await page.reload();
  await appReady(page);
  await expect(narratorRow(page)).toContainText('Book default · E2E Cora');
  await expect(banner).toHaveCount(0);
  await expect(render).toHaveText('Render chapter');
  await expect(render).toBeEnabled();
});

test('voice state stays consistent moving between the book and chapter pages', async ({ page }) => {
  await chooseBookVoice(page, 'E2E Cora');

  await openChapterFromContents(page, 'Chapter Two');
  await castMode(page);
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/chapter/${two}`));
  await expect(narratorRow(page)).toContainText('Book default · E2E Cora');

  // Override here, then the Cast stage must still show the book voice.
  const sheet = await openNarratorSheet(page);
  const overridden = waitForPut(page, new RegExp(`^/api/chapters/${two}$`));
  await sheet.getByRole('option', { name: /^E2E Aria/ }).click();
  expect((await overridden).ok()).toBe(true);
  await page.reload();
  await appReady(page);
  await expect(narratorRow(page)).toContainText('Chapter voice · E2E Aria');

  await page.goto(castUrl());

  await appReady(page);
  await expect(bookVoicePicker(page)).toContainText('E2E Cora');
  await page.reload();
  await appReady(page);
  await expect(bookVoicePicker(page)).toContainText('E2E Cora');

  // And Chapter One, never overridden, still follows the book voice.
  await openChapterFromContents(page, 'Chapter One');
  await castMode(page);
  await expect(narratorRow(page)).toContainText('Book default · E2E Cora');
});
