import { expect, test, type Page } from '@playwright/test';

const title = (page: Page) => page.getByRole('heading', { level: 1 });

for (const [address, topic] of [
  ['/docs/handbook/index.html', 'Library'],
  ['/docs/handbook/', 'Library'],
  ['/docs/handbook/index.html#getting-started/quick-tour', '5-Minute Workflow Tour'],
  ['/docs/handbook/index.html#/concepts/voices', 'Voices, Variants & Samples'],
  ['/docs/demo/#/handbook/api/overview', 'Gateway Overview & Enabling'],
  ['/docs/handbook/index.html#no/such', "That topic isn't here"],
]) {
  test(`${address} lands on ${topic}`, async ({ page }) => {
    await page.goto(address);
    await expect(title(page)).toHaveText(topic);
    await expect(page).toHaveURL(/\/docs\/demo\/.*#\/handbook/);
  });
}

const home = 'https://brightodditypress.com/audiobook-studio/';

test('the home page sends people to the demo and the full site', async ({ page }) => {
  await page.goto('/docs/index.html');
  await expect(page.getByRole('link', { name: 'See everything' })).toHaveAttribute('href', home);
  await page.getByRole('link', { name: 'Try the demo' }).click();
  await expect(page.getByText('Audiobook Studio demo with sample data')).toBeVisible();
});

for (const [from, to] of [
  ['/docs/coming-soon-developers.html', `${home}developers/`],
  ['/docs/coming-soon-hobbyists.html', `${home}writers/`],
]) {
  test(`${from} forwards to ${to}`, async ({ page }) => {
    await page.route(`${home}**`, route => route.fulfill({ contentType: 'text/html', body: '<h1>Moved</h1>' }));
    await page.goto(from);
    await expect(page).toHaveURL(to);
  });
}

test('the public page is the reader alone, and its scene plays', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/docs/demo/#/handbook/user-guide/voice-lab');
  await expect(title(page)).toHaveText('Voice Lab');
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open this screen' })).toHaveCount(0);
  await expect(page.getByText('Audiobook Studio demo with sample data')).toHaveCount(0);
  await expect(page.frameLocator('iframe[title="Make a voice from samples"]').locator('[data-testid="scene"]'))
    .toHaveAttribute('data-scene-step', '2', { timeout: 40_000 });
  await page.getByRole('navigation', { name: 'Help topics' }).getByRole('link', { name: 'Cast', exact: true }).click();
  await expect(title(page)).toHaveText('Cast');
  await page.goBack();
  await expect(title(page)).toHaveText('Voice Lab');
  expect(errors).toEqual([]);
  await page.getByRole('link', { name: 'Audiobook Studio', exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/index\.html$/);
});

test('a topic opened in a new tab is that topic', async ({ page, context }) => {
  await page.goto('/docs/demo/#/handbook/user-guide/voice-lab');
  const opened = context.waitForEvent('page');
  await page.getByRole('navigation', { name: 'Help topics' }).getByRole('link', { name: 'Backups', exact: true }).click({ button: 'middle' });
  await expect(title(await opened)).toHaveText('Backups');
});
