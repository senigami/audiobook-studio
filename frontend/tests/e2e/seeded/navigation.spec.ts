import { expect, test } from '@playwright/test';
import { prepareSeededBook, type SeededBook } from './helpers';

// Real backend, seeded by seeded_backend.py. No API mocking.
// Story: deep links to a book, a chapter and the queue survive a reload, and the
// browser's back and forward buttons walk the same trail.

let book: SeededBook;

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  book = await prepareSeededBook(request);
});

test.describe.configure({ mode: 'serial' });

test('a deep link to a chapter survives a reload', async ({ page }) => {
  const chapter = book.chapters[1];
  await page.goto(`/book/${book.id}/chapter/${chapter.id}`);
  await expect(page.getByRole('tab', { name: 'Cast' })).toBeVisible();
  await expect(page.getByText(chapter.title, { exact: true }).first()).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/chapter/${chapter.id}`));
  await expect(page.getByRole('tab', { name: 'Cast' })).toBeVisible();
  await expect(page.getByText(chapter.title, { exact: true }).first()).toBeVisible();
});

test('a deep link to a book stage survives a reload', async ({ page }) => {
  await page.goto(`/book/${book.id}/cast`);
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/cast`));
  await expect(page.getByRole('link', { name: 'Cast' }).first()).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/cast`));
  await expect(page.getByRole('link', { name: 'Cast' }).first()).toBeVisible();
});

test('a deep link to the activity page, which hosts the queue, survives a reload', async ({ page }) => {
  await page.goto('/activity');
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

// /queue is not a page: it opens the queue drawer and rewrites the URL to the page
// underneath, so the open drawer does not survive a reload. Owner call whether it should.
test.fixme('the queue drawer deep link keeps /queue across a reload', async ({ page }) => {
  await page.goto('/queue');
  await page.reload();
  await expect(page).toHaveURL(/\/queue$/);
});

test('back and forward walk the trail between book, chapter and activity', async ({ page }) => {
  const chapter = book.chapters[0];
  await page.goto(`/book/${book.id}/cast`);
  await page.goto(`/book/${book.id}/chapter/${chapter.id}`);
  await expect(page.getByRole('tab', { name: 'Cast' })).toBeVisible();
  await page.goto('/activity');
  await expect(page).toHaveURL(/\/activity$/);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/chapter/${chapter.id}`));
  await expect(page.getByRole('tab', { name: 'Cast' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/cast`));

  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/book/${book.id}/chapter/${chapter.id}`));
  await page.goForward();
  await expect(page).toHaveURL(/\/activity$/);
});
