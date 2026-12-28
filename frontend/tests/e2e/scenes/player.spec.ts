import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const player = (page: Page) => page.locator('[data-testid="scene"]');
const step = async (page: Page) => Number(await player(page).getAttribute('data-scene-step'));
const open = (page: Page, id: string) => page.goto(`/index.html#/scene/${id}`);

test('Pause holds the step and Play carries on from it', async ({ page }) => {
  await open(page, 'add-book');
  await expect(player(page)).toHaveAttribute('data-scene-step', '2', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(player(page)).toHaveAttribute('data-scene-state', 'paused');
  const held = await step(page);
  // A step lasts under 3 s, so staying put for 5 s means it is held.
  await expect(page.waitForFunction(
    at => document.querySelector('[data-testid="scene"]')?.getAttribute('data-scene-step') !== String(at),
    held, { timeout: 5_000 })).rejects.toThrow();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(player(page)).toHaveAttribute('data-scene-step', String(held + 1), { timeout: 15_000 });
});

test('the stage cannot be clicked or tabbed into', async ({ page }) => {
  await open(page, 'add-book');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(player(page)).toHaveAttribute('data-scene-state', 'paused');
  const before = await page.locator('#root').innerHTML();
  const voices = await page.locator('#root').getByText('Voices', { exact: true }).first().boundingBox();
  await page.mouse.click(voices!.x + 4, voices!.y + 4);
  expect(await page.locator('#root').innerHTML()).toBe(before);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#root'))).toBe(false);
  }
});

test('a scene page has no serious accessibility problem', async ({ page }) => {
  await open(page, 'add-book');
  await page.getByRole('button', { name: 'Pause' }).click();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
    .map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
});

test('with reduced motion nothing plays until Play', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'add-book');
  await expect(player(page)).toHaveAttribute('data-scene-state', 'paused');
  await expect(player(page)).toHaveAttribute('data-scene-step', '9', { timeout: 30_000 });
  await expect(page.locator('[data-testid="scene-pointer"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(player(page)).toHaveAttribute('data-scene-state', 'playing');
  await expect(player(page)).toHaveAttribute('data-scene-step', '2', { timeout: 30_000 });
});

// Writes pictures for a person to read; skipped unless a folder is named.
test('screenshots', async ({ page }) => {
  test.skip(!process.env.SHOTS_DIR, 'SHOTS_DIR not set');
  test.setTimeout(240_000);
  for (const id of ['cast-chapter', 'queue-control', 'choose-voices']) {
    for (const [name, theme, width] of [['light', 'light', 1000], ['dark', 'dark', 1000], ['390', 'light', 390]] as const) {
      await page.setViewportSize({ width, height: width === 390 ? 780 : 700 });
      // A blank page first: going from one hash to the next would not load afresh.
      await page.goto('about:blank');
      await open(page, id);
      const stage = width === 390 ? page.frameLocator('iframe[title="Scene"]').locator('[data-testid="scene"]') : player(page);
      await expect(stage).toBeAttached();
      await page.evaluate(t => window.postMessage({ type: 'studio-scene', theme: t }, window.location.origin), theme);
      await expect(stage).toHaveAttribute('data-scene-state', 'done', { timeout: 60_000 });
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${id}-${name}.png` });
    }
  }
});
