import { expect, test } from '@playwright/test';
import { fulfillJson, mockShell, project } from './a11y/shellMocks';

// Only a real browser shows this: the page fade and the late first draw of a
// page whose code is still loading do not happen in jsdom.
const FIRST = 'switch-book-1';
const OTHER = 'switch-book-2';
const TITLES: Record<string, string> = { [FIRST]: 'First Book', [OTHER]: 'Other Book' };

for (const gap of [100, 300, 600, 1200]) {
  test(`switching to another book and back ${gap} ms later ends on the clicked book with its chapters`, async ({ page }) => {
    await mockShell(page);
    for (const id of [FIRST, OTHER]) {
      await page.route(new RegExp(`/api/projects/${id}/characters(\\?.*)?$`), (route) => fulfillJson(route, []));
      await page.route(`**/api/projects/${id}/audiobooks`, (route) => fulfillJson(route, []));
      await page.route(`**/api/projects/${id}`, (route) => fulfillJson(route, project(id, TITLES[id])));
      await page.route(`**/api/projects/${id}/chapters`, (route) => fulfillJson(route, [
        { id: `chapter-of-${id}`, project_id: id, title: `Chapter of ${TITLES[id]}` },
      ]));
    }
    // Both books are in the sidebar once each has been opened.
    await page.goto(`/book/${OTHER}/contents`);
    await expect(page.getByText('Chapter of Other Book').first()).toBeVisible();
    // A fresh load, so the book redirect's code loads on the first click, as it does in a new visit.
    await page.goto(`/book/${FIRST}/contents`);
    await expect(page.getByText('Chapter of First Book').first()).toBeVisible();

    const recent = page.getByRole('group', { name: 'Recent books' }).first();
    const other = await recent.getByRole('button', { name: 'Other Book' }).elementHandle();
    const first = await recent.getByRole('button', { name: 'First Book' }).elementHandle();
    await page.evaluate(([away, back, wait]) => new Promise<void>((resolve) => {
      (away as HTMLElement).click();
      setTimeout(() => { (back as HTMLElement).click(); resolve(); }, wait as number);
    }), [other, first, gap] as const);

    await expect(page).toHaveURL(new RegExp(`/book/${FIRST}/contents$`));
    await expect(page.getByText('Chapter of First Book').first()).toBeVisible();
    await expect(page.getByText('Chapter of Other Book')).toHaveCount(0);
  });
}
