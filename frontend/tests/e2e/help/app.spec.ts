import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const SCENE_TITLE = 'Make a voice from samples';
const scene = (page: Page) => page.frameLocator(`iframe[title="${SCENE_TITLE}"]`).locator('[data-testid="scene"]');
const stage = (page: Page) => page.frameLocator(`iframe[title="${SCENE_TITLE}"]`).frameLocator('iframe[title="Scene"]');
const title = (page: Page) => page.getByRole('heading', { level: 1 });

const open = async (page: Page, topic: string) => {
  await page.goto(`/help/${topic}`);
  // The startup screen covers the app until the voice server answers.
  await expect(page.getByTestId('startup-skeleton')).toHaveCount(0, { timeout: 60_000 });
};

test('a topic and its scene load with no request leaving Studio', async ({ page, baseURL }) => {
  const outside: string[] = [];
  await page.context().route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(baseURL!)) return route.continue();
    outside.push(url);
    return route.abort();
  });
  page.on('request', request => {
    const url = request.url();
    if (/^(https?|wss?):/.test(url) && new URL(url).host !== new URL(baseURL!).host) outside.push(url);
  });
  await open(page, 'user-guide/voice-lab');
  await expect(scene(page)).toHaveAttribute('data-scene-step', '2', { timeout: 40_000 });
  expect(outside).toEqual([]);
});

test('the scene plays, pauses, and changes theme without starting again', async ({ page }) => {
  await open(page, 'user-guide/voice-lab');
  const address = await page.locator(`iframe[title="${SCENE_TITLE}"]`).getAttribute('src');
  await expect(scene(page)).toHaveAttribute('data-scene-step', '2', { timeout: 40_000 });
  const controls = page.frameLocator(`iframe[title="${SCENE_TITLE}"]`);
  await controls.getByRole('button', { name: 'Pause' }).click();
  await expect(scene(page)).toHaveAttribute('data-scene-state', 'paused');
  const held = await scene(page).getAttribute('data-scene-step');

  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(stage(page).locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(scene(page)).toHaveAttribute('data-scene-step', held!);
  await expect(scene(page)).toHaveAttribute('data-scene-state', 'paused');
  await expect(page.locator(`iframe[title="${SCENE_TITLE}"]`)).toHaveAttribute('src', address!);

  await controls.getByRole('button', { name: 'Play' }).click();
  await expect(scene(page)).toHaveAttribute('data-scene-step', String(Number(held) + 1), { timeout: 20_000 });
});

// A short window: the scene's controls sit below it, so a scene that scrolled to its
// own target would take the page with it.
for (const topic of ['voice-lab', 'chapter-editor']) {
  test(`a playing scene leaves the reader of ${topic} where they are`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await open(page, `user-guide/${topic}`);
    const where = () => title(page).evaluate(element => element.getBoundingClientRect().top);
    const before = await where();
    const first = page.frameLocator('.help-scene iframe >> nth=0').locator('[data-testid="scene"]');
    await expect(first).toHaveAttribute('data-scene-step', '4', { timeout: 40_000 });
    expect(await where()).toBe(before);
  });
}

test('Back and Forward move between topics, and the title names the topic', async ({ page }) => {
  await open(page, 'user-guide/voice-lab');
  await expect(page).toHaveTitle('Voice Lab | Audiobook Studio Help');
  await expect(scene(page)).toHaveAttribute('data-scene-step', '1', { timeout: 40_000 });
  const list = page.getByRole('navigation', { name: 'Help topics' });
  await list.getByRole('link', { name: 'Cast', exact: true }).click();
  await expect(title(page)).toHaveText('Cast');
  await expect(page).toHaveTitle('Cast | Audiobook Studio Help');
  await list.getByRole('link', { name: 'Library' }).click();
  await expect(title(page)).toHaveText('Library');
  await page.goBack();
  await expect(title(page)).toHaveText('Cast');
  await page.goBack();
  await expect(title(page)).toHaveText('Voice Lab');
  await page.goForward();
  await expect(title(page)).toHaveText('Cast');
});

for (const theme of ['light', 'dark']) {
  test(`axe finds nothing serious on a topic, ${theme}, and the list has one heading level`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('studio-theme', value), theme);
    await open(page, 'user-guide/chapter-editor');
    await expect(title(page)).toHaveText('Chapter Workspace');
    // The scene page is the demo's own, with its own checks.
    const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
    expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    expect(violations.filter(v => v.id === 'heading-order')).toEqual([]);
    const list = page.getByRole('navigation', { name: 'Help topics' });
    expect(await list.locator('h1, h2, h3, h4').evaluateAll(all => all.map(h => `${h.tagName} ${h.textContent}`))).toEqual(
      ['Your book', 'Voices', 'If something breaks', 'Getting started', 'More about Studio', 'For developers']
        .map(name => `H2 ${name}`),
    );
  });
}

test('at phone width, opening a topic from search moves the focus to its heading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'user-guide/voice-lab');
  await expect(page.locator('header').getByText('Help', { exact: true })).toBeVisible();
  await page.getByText('Topics', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Search Help' }).fill('backups');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Backups');
  await expect(title(page)).toBeFocused();
});
