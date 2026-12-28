import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const player = (page: Page) => page.locator('[data-testid="scene"]');
const step = async (page: Page) => Number(await player(page).getAttribute('data-scene-step'));
const stage = (page: Page) => page.frameLocator('iframe[title="Scene"]');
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

// Each hold is far longer than what is left of the render, which must stand still too.
for (const [id, held, into] of [['render-chapter', 2, 0], ['queue-control', 5, 0], ['queue-control', 5, 1_200]] as const) {
  test(`${id} plays on after a pause ${into} ms into step ${held}, in the middle of a render`, async ({ page }) => {
    await open(page, id);
    await expect(player(page)).toHaveAttribute('data-scene-step', String(held), { timeout: 30_000 });
    await page.waitForTimeout(into);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(player(page)).toHaveAttribute('data-scene-state', 'paused');
    await page.waitForTimeout(8_000);
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(player(page)).toHaveAttribute('data-scene-state', 'done', { timeout: 30_000 });
  });
}

test('the stage cannot be clicked or tabbed into', async ({ page }) => {
  await open(page, 'add-book');
  await expect(player(page)).toHaveAttribute('data-scene-step', '1');
  await page.getByRole('button', { name: 'Pause' }).click();
  const app = stage(page).locator('#root');
  const voices = await app.getByText('Voices', { exact: true }).first().boundingBox();
  const before = await app.innerHTML();
  await page.mouse.click(voices!.x + 4, voices!.y + 4);
  expect(await app.innerHTML()).toBe(before);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME');
  }
});

test('a covered control ends the scene, naming the step', async ({ page }) => {
  await page.addInitScript(() => {
    const cover = document.createElement('div');
    setInterval(() => {
      const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'New book');
      if (!button) return;
      const box = button.getBoundingClientRect();
      cover.style.cssText = `position:fixed;z-index:99999;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
      document.body.appendChild(cover);
    }, 20);
  });
  await open(page, 'add-book');
  await expect(player(page)).toHaveAttribute('data-scene-state', 'error', { timeout: 30_000 });
  await expect(page.locator('[data-testid="scene-caption"]'))
    .toHaveText('Scene add-book, step 1: button:text("New book") is off the stage, covered or invisible');
});

test('the pointer follows a control that moves after it was aimed at', async ({ page }) => {
  await page.addInitScript(() => {
    const log = { inside: [] as boolean[] };
    (window as any).__clicks = log;
    const button = () => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'New book');
    const timer = setInterval(() => {
      // The first aim has happened once the pointer is drawn.
      if (!button() || !document.querySelector('[data-testid="scene-pointer"]')) return;
      button()!.style.transform = 'translateX(-200px)';
      clearInterval(timer);
    }, 20);
    document.addEventListener('click', () => {
      const at = new DOMMatrix(getComputedStyle(document.querySelector('[data-testid="scene-pointer"]')!).transform);
      const box = button()!.getBoundingClientRect();
      log.inside.push(at.e >= box.left && at.e <= box.right && at.f >= box.top && at.f <= box.bottom);
    }, { capture: true, once: true });
  });
  await open(page, 'add-book');
  await expect(player(page)).toHaveAttribute('data-scene-step', '2', { timeout: 30_000 });
  const frame = page.frames().find(item => item.url().includes('stage=1'))!;
  expect(await frame.evaluate(() => (window as any).__clicks.inside)).toEqual([true]);
});

test('on a phone the stage stays large and follows the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await open(page, 'add-book');
  const frame = page.locator('iframe[title="Scene"]');
  for (let step = 1; step <= 6; step++) {
    await expect(player(page)).toHaveAttribute('data-scene-step', String(step), { timeout: 20_000 });
    expect(await frame.evaluate(element => element.getBoundingClientRect().width / (element as HTMLElement).offsetWidth))
      .toBeGreaterThanOrEqual(0.8);
    // Only the pan moves the view; a scrolled box would leave the pointer off centre.
    expect(await frame.evaluate(element => [element.parentElement!.scrollLeft, element.parentElement!.scrollTop, window.scrollY]))
      .toEqual([0, 0, 0]);
    // Polled until the pointer and the view have both finished moving.
    await expect(async () => {
      const tip = await stage(page).locator('[data-testid="scene-pointer"]').boundingBox();
      expect(tip!.x).toBeGreaterThan(0);
      expect(tip!.x).toBeLessThan(390);
      expect(tip!.y).toBeLessThan(760 - 72);
    }).toPass({ timeout: 2_000 });
  }
});

test('a scene page has no serious accessibility problem', async ({ page }) => {
  await open(page, 'add-book');
  await page.getByRole('button', { name: 'Pause' }).click();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
    .map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
});

test('the queue scene ends on the finished render however often it is paused', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, 'queue-control');
  // Each pause lands late in a render step, where starting that step over costs the most.
  for (const [step, into] of [['4', 2_000], ['6', 2_000], ['6', 1_300], ['6', 1_300]] as const) {
    await expect(player(page)).toHaveAttribute('data-scene-step', step, { timeout: 30_000 });
    await page.waitForTimeout(into);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(1_000);
    await page.getByRole('button', { name: 'Play' }).click();
  }
  await expect(player(page)).toHaveAttribute('data-scene-state', 'done', { timeout: 30_000 });
  await expect(stage(page).getByRole('status').filter({ hasText: 'The Long Stair completed.' })).toBeAttached({ timeout: 1 });
});

test('with reduced motion nothing plays until Play', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'queue-control');
  await expect(player(page)).toHaveAttribute('data-scene-state', 'paused');
  await expect(player(page)).toHaveAttribute('data-scene-step', '0');
  await expect(stage(page).getByRole('button', { name: 'Resume Processing' })).toBeAttached();
  await expect(stage(page).locator('[data-testid="scene-pointer"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(player(page)).toHaveAttribute('data-scene-state', 'done', { timeout: 60_000 });
  // Resting at the end and playing again takes one press.
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(player(page)).toHaveAttribute('data-scene-step', '1', { timeout: 15_000 });
});

test('the button stays usable at the end, and stops the next run', async ({ page }) => {
  await open(page, 'import-manuscript');
  await page.getByRole('button', { name: 'Pause' }).focus();
  await expect(player(page)).toHaveAttribute('data-scene-state', 'done', { timeout: 40_000 });
  await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play' })).toBeFocused();
  // The next run would start after 4 s.
  await expect(page.waitForFunction(
    () => document.querySelector('[data-testid="scene"]')?.getAttribute('data-scene-state') !== 'done',
    null, { timeout: 5_000 })).rejects.toThrow();
  await page.keyboard.press('Space');
  await expect(player(page)).toHaveAttribute('data-scene-state', 'playing');
  await expect(player(page)).toHaveAttribute('data-scene-step', '1', { timeout: 15_000 });
});

test('an embedded scene opens in the theme its address names', async ({ page }) => {
  for (const [theme, address] of [
    ['dark', '#/scene/add-book?embed=1&theme=dark'],
    ['light', '#/scene/add-book?embed=1&theme=light'],
    ['dark', '?embed=1&theme=dark#/scene/add-book'],
  ]) {
    await page.goto('about:blank');
    await page.goto(`/index.html${address}`);
    await expect(player(page)).toHaveAttribute('data-scene-step', '1');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(stage(page).locator('html')).toHaveAttribute('data-theme', theme);
  }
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
      await expect(player(page)).toHaveAttribute('data-scene-step', '1');
      await page.evaluate(t => window.postMessage({ type: 'studio-scene', theme: t }, window.location.origin), theme);
      await expect(player(page)).toHaveAttribute('data-scene-state', 'done', { timeout: 60_000 });
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${id}-${name}.png` });
    }
  }
});
