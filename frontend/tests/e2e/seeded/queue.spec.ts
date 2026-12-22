import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { prepareSeededBook, type SeededBook } from './helpers';

// Real backend, seeded by seeded_backend.py. No API mocking, no real render.
// The queue is paused first, so enqueued chapters stay queued and the stories
// assert queue state only: enqueue, reorder, cancel, requeue, and that the state
// survives a reload, each read from the server API.

let book: SeededBook;

interface QueueRow {
  id: string;
  chapter_id: string;
  status: string;
}

async function serverQueue(request: APIRequestContext): Promise<QueueRow[]> {
  const res = await request.get('/api/processing_queue');
  expect(res.ok()).toBe(true);
  return res.json();
}

const liveRows = (rows: QueueRow[]) => rows.filter((r) => !['done', 'failed', 'cancelled'].includes(r.status));

async function enqueue(request: APIRequestContext, chapterId: string): Promise<string> {
  const res = await request.post('/api/processing_queue', {
    multipart: { project_id: book.id, chapter_id: chapterId, speaker_profile: 'E2E Aria' },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).queue_id;
}

// The page hydrates after the TTS Server reports ready, so allow it longer than the default.
const SHOWN = { timeout: 20_000 };
const chapterOne = (page: Page) => page.getByText(/^Chapter One/).first();
const chapterTwo = (page: Page) => page.getByText(/^Chapter Two/).first();

async function wipeQueue(request: APIRequestContext) {
  await request.delete('/api/processing_queue');
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  book = await prepareSeededBook(request);
  // Paused, so nothing leaves "queued" while the stories run.
  expect((await request.post('/api/generation/pause')).ok()).toBe(true);
  await wipeQueue(request);
});

test.afterAll(async ({ request }) => {
  await wipeQueue(request);
  await request.post('/api/generation/resume');
});

test.describe.configure({ mode: 'serial' });

test('two chapters enqueue and the queue survives a reload', async ({ page, request }) => {
  expect(liveRows(await serverQueue(request))).toHaveLength(0);
  await enqueue(request, book.chapters[0].id);
  await enqueue(request, book.chapters[1].id);

  const rows = liveRows(await serverQueue(request));
  expect(rows.map((r) => r.chapter_id)).toEqual([book.chapters[0].id, book.chapters[1].id]);

  await page.goto('/activity');
  await expect(chapterOne(page)).toBeVisible(SHOWN);
  await expect(chapterTwo(page)).toBeVisible(SHOWN);

  await page.reload();
  await expect(chapterOne(page)).toBeVisible(SHOWN);
  await expect(chapterTwo(page)).toBeVisible(SHOWN);
  expect(liveRows(await serverQueue(request)).map((r) => r.chapter_id)).toEqual([
    book.chapters[0].id,
    book.chapters[1].id,
  ]);
});

test('enqueuing a chapter twice does not add a second row', async ({ request }) => {
  const before = liveRows(await serverQueue(request));
  const again = await enqueue(request, book.chapters[0].id);
  expect(again).toBe(before[0].id);
  expect(liveRows(await serverQueue(request))).toHaveLength(2);
});

test('a reorder is stored by the server and survives a reload', async ({ page, request }) => {
  const [first, second] = liveRows(await serverQueue(request));
  const reorder = await request.put('/api/processing_queue/reorder', {
    data: { queue_ids: [second.id, first.id] },
  });
  expect(reorder.ok()).toBe(true);
  expect(liveRows(await serverQueue(request)).map((r) => r.id)).toEqual([second.id, first.id]);

  await page.goto('/activity');
  await expect(chapterTwo(page)).toBeVisible(SHOWN);
  await page.reload();
  await expect(chapterOne(page)).toBeVisible(SHOWN);
  expect(liveRows(await serverQueue(request)).map((r) => r.id)).toEqual([second.id, first.id]);
  // The Activity page hosts the queue (/queue only opens a drawer). It lists Chapter Two above Chapter One.
  const boxTwo = await chapterTwo(page).boundingBox();
  const boxOne = await chapterOne(page).boundingBox();
  expect(boxTwo!.y).toBeLessThan(boxOne!.y);
});

test('cancelling a queued chapter from the queue page removes it on the server', async ({ page, request }) => {
  await page.goto('/activity');
  const rows = page.getByRole('listitem').filter({ hasText: 'Chapter Two' });
  await rows.getByRole('button', { name: 'Remove from queue' }).click();
  await expect(chapterTwo(page)).toBeHidden(SHOWN);

  // The request waits for the undo window, so poll the server rather than sleep.
  await expect
    .poll(async () => liveRows(await serverQueue(request)).map((r) => r.chapter_id), { timeout: 30_000 })
    .toEqual([book.chapters[0].id]);

  await page.reload();
  await expect(chapterTwo(page)).toBeHidden(SHOWN);
  await expect(chapterOne(page)).toBeVisible(SHOWN);
});

test('a cancelled chapter can be queued again', async ({ page, request }) => {
  const id = await enqueue(request, book.chapters[1].id);
  const rows = liveRows(await serverQueue(request));
  expect(rows.map((r) => r.chapter_id).sort()).toEqual([book.chapters[0].id, book.chapters[1].id].sort());
  expect(rows.map((r) => r.id)).toContain(id);

  await page.goto('/activity');
  await expect(chapterTwo(page)).toBeVisible(SHOWN);
  await page.reload();
  await expect(chapterTwo(page)).toBeVisible(SHOWN);
  expect(liveRows(await serverQueue(request))).toHaveLength(2);
});
