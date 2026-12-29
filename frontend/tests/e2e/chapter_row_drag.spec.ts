import { expect, test } from '@playwright/test';
import { PROJECT_ID, fulfillJson, mockBook, mockShell } from './a11y/shellMocks';

// Only a real mouse can show this: framer-motion will not start a drag on a button.
const chapters = ['One', 'Two', 'Three'].map((title, index) => ({
  id: `c${index + 1}`, project_id: PROJECT_ID, title, word_count: 10, char_count: 50, audio_status: 'unprocessed',
}));

test('a row drags to reorder from its title, and only a click or Enter opens it', async ({ page }) => {
  await mockShell(page);
  await mockBook(page);
  let saved = '';
  let finishSave = () => {};
  const saveHeld = new Promise<void>((resolve) => { finishSave = resolve; });
  await page.route(`**/api/projects/${PROJECT_ID}/chapters`, (route) => {
    const order: string[] = saved ? ['c2', 'c3', 'c1'] : ['c1', 'c2', 'c3'];
    return fulfillJson(route, order.map((id) => chapters.find((c) => c.id === id)));
  });
  await page.route('**/reorder_chapters**', async (route) => {
    saved = route.request().postData() ?? '';
    await saveHeld;
    return fulfillJson(route, { status: 'success' });
  });
  await page.goto(`/book/${PROJECT_ID}/contents`);

  const rows = page.locator('[data-testid^="chapter-table-row-"]');
  const title = rows.first().getByText('One', { exact: true });
  await expect(title).toBeVisible();
  const from = (await title.boundingBox())!;
  const to = (await rows.nth(2).boundingBox())!;
  await page.mouse.move(from.x + 4, from.y + from.height / 2);
  await page.mouse.down();
  // One move per frame, as a hand moves: framer-motion samples once a frame.
  const start = from.y + from.height / 2;
  for (let step = 1; step <= 20; step += 1) {
    await page.mouse.move(from.x + 4, start + ((to.y + to.height - start) * step) / 20);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await page.mouse.up();

  // The new order is what gets saved; the dragged first chapter is no longer first.
  await expect.poll(() => saved).toContain('["c2",');
  // Still saving: the row stays where it was dropped, then again once saved.
  await expect(rows.last()).toContainText('One');
  finishSave();
  await expect(rows.last()).toContainText('One');
  await expect(page).toHaveURL(/\/contents$/);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');

  await page.getByRole('button', { name: 'Open Two' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/chapter\/c2/);
  await page.goBack();
  await page.getByRole('button', { name: 'Open Three' }).focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/chapter\/c3/);
  await page.goBack();
  // The row, not its text: a row click waits for the list to stop moving.
  await page.getByTestId('chapter-table-row-c2').click();
  await expect(page).toHaveURL(/chapter\/c2/);
});
