import { expect, test } from '@playwright/test';
import { appReady, bootSeededBook } from './seed';

// Real backend, seeded by seeded_backend.py. No API mocking.

let bookId = '';
let chapterId = '';

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  const book = await bootSeededBook(request);
  bookId = book.id;
  // Two paragraphs: the caret starts in the first, so the second shows Play only on hover.
  const made = await request.post(`/api/projects/${bookId}/chapters`, {
    multipart: { title: 'Width chapter', text_content: 'The first paragraph.\n\nThe second paragraph.', sort_order: '9' },
  });
  expect(made.ok()).toBe(true);
  chapterId = (await made.json()).chapter.id;
});

test.afterAll(async ({ request }) => {
  await request.delete(`/api/chapters/${chapterId}`);
});

test.use({ viewport: { width: 1600, height: 900 } });

test('the slider widens the text, and the width survives a reload', async ({ page }) => {
  await page.goto(`/book/${bookId}/chapter/${chapterId}`);
  await appReady(page);
  await page.getByRole('tab', { name: 'Write', exact: true }).click();
  const text = page.locator('.write-tool textarea');
  const width = async () => Math.round((await text.boundingBox())!.width);

  await page.getByRole('button', { name: 'Text width' }).click();
  const slider = page.getByRole('slider', { name: 'Text width' });
  await expect(slider).toHaveValue('50');
  const half = await width();
  await slider.press('End');
  await expect.poll(width).toBeGreaterThan(half + 100);
  const full = await width();

  await page.reload();
  await appReady(page);
  await page.getByRole('tab', { name: 'Write', exact: true }).click();
  await expect.poll(width).toBe(full);
});

test('the pointer can cross the margin from a paragraph to its Play button', async ({ page }) => {
  await page.goto(`/book/${bookId}/chapter/${chapterId}`);
  await appReady(page);
  await page.getByRole('tab', { name: 'Write', exact: true }).click();
  const text = (await page.locator('.write-tool textarea').boundingBox())!;
  const play = page.getByRole('button', { name: 'Play paragraph 2' });
  await expect(play).toHaveCount(0);

  // Paragraph 2 is the third row.
  await page.mouse.move(text.x + 60, text.y + 75);
  await expect(play).toBeVisible();
  const button = (await play.boundingBox())!;
  expect(button.x + button.width).toBeLessThan(text.x);
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2, { steps: 20 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(play).toBeVisible();
});
