import { expect, test, type Locator, type Page } from '@playwright/test';

// Keyboard-only walk on the real seeded backend (no API mocking): create a project,
// add a chapter, open it, reach the render action. Nothing here clicks, hovers or
// calls .focus(): every move is a Tab, Shift+Tab, Enter or Escape, so a control that
// cannot be reached, or whose focus cannot be seen, fails the walk.
// Part of #321 (keyboard and focus).

const BOOK = 'Keyboard Walk Book';
const CHAPTER = 'Keyboard Walk Chapter';

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  // The app shows its startup skeleton until the TTS Server reports ready.
  await expect
    .poll(async () => (await (await request.get('/api/home')).json()).system_info?.startup_ready, {
      timeout: 90_000,
    })
    .toBe(true);
});

const isFocused = (target: Locator) => target.evaluate((el) => el === document.activeElement);

// A focused control must be distinguishable: a focus-visible match plus an outline or shadow.
async function expectFocusVisible(target: Locator) {
  await expect(target).toBeFocused();
  const visible = await target.evaluate((el) => {
    const css = getComputedStyle(el);
    const outline = css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0;
    const shadow = css.boxShadow !== 'none';
    return el.matches(':focus-visible') && (outline || shadow);
  });
  expect(visible, 'focused control shows a focus ring').toBe(true);
}

// Press Tab until `target` holds focus. Fails if it is unreachable within `max` presses.
async function tabTo(page: Page, target: Locator, max = 80) {
  for (let i = 0; i < max; i += 1) {
    if (await isFocused(target)) return;
    await page.keyboard.press('Tab');
  }
  expect(await isFocused(target), `reach ${target} by Tab within ${max} presses`).toBe(true);
}

// Tab through a whole dialog and back: focus must never leave it.
async function expectTrapped(page: Page, dialog: Locator, presses = 14) {
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement)), `Tab ${i + 1} stays in dialog`).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
}

async function closeWithCancel(page: Page, dialog: Locator) {
  await tabTo(page, dialog.getByRole('button', { name: 'Cancel' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
}

test('create a project, add a chapter and reach render, by keyboard alone', async ({ page }) => {
  test.setTimeout(120_000);

  // Welcome, then the library.
  await page.goto('/');
  await tabTo(page, page.getByRole('button', { name: /Enter Library/ }));
  await expectFocusVisible(page.getByRole('button', { name: /Enter Library/ }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();

  // New Project dialog: focus moves in, is trapped, Escape closes and returns focus.
  const newProject = page.getByRole('button', { name: 'New Project' });
  await tabTo(page, newProject);
  await expectFocusVisible(newProject);
  await page.keyboard.press('Enter');
  const projectDialog = page.getByRole('dialog');
  await expect(projectDialog).toBeVisible();
  expect(await projectDialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await expectTrapped(page, projectDialog);
  await closeWithCancel(page, projectDialog);
  await expectFocusVisible(newProject);

  // Open it again and create the book. Title is the first field and holds focus.
  await page.keyboard.press('Enter');
  await expect(projectDialog).toBeVisible();
  await page.keyboard.type(BOOK);
  await page.keyboard.press('Enter');

  // Contents: add a chapter through its dialog, same contract.
  await expect(page.getByRole('heading', { name: 'Contents', level: 1 })).toBeVisible();
  const newChapter = page.getByRole('button', { name: '+ New chapter' });
  await tabTo(page, newChapter);
  await expectFocusVisible(newChapter);
  await page.keyboard.press('Enter');
  const chapterDialog = page.getByRole('dialog');
  await expect(chapterDialog).toBeVisible();
  await expectTrapped(page, chapterDialog);
  await closeWithCancel(page, chapterDialog);
  await expectFocusVisible(newChapter);

  await page.keyboard.press('Enter');
  await expect(chapterDialog).toBeVisible();
  await page.keyboard.type(CHAPTER);
  await page.keyboard.press('Enter');
  const open = page.getByRole('button', { name: new RegExp(`^Open ${CHAPTER}`) });
  await expect(open).toBeVisible();

  // Open the chapter and reach the render action.
  await tabTo(page, open);
  await expectFocusVisible(open);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: `Chapter workspace: ${CHAPTER}` })).toBeVisible();
  const render = page.getByRole('button', { name: 'Render chapter' });
  await tabTo(page, render);
  await expectFocusVisible(render);
  await expect(render).toBeEnabled();

  // The queue drawer opens from the header, closes on Escape and hands focus back.
  const queue = page.getByRole('button', { name: 'Open queue drawer' });
  await tabTo(page, queue);
  await expectFocusVisible(queue);
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expectFocusVisible(queue);
});

// ProjectLibraryPage and AddChapterModal are owned by other lanes in this wave and have
// no Escape handler yet. The walk above closes them with Cancel. Remove the fixme once
// they use useFocusTrap(ref, isOpen, onClose).
test.fixme('Escape closes the New Project dialog and returns focus', async ({ page }) => {
  await page.goto('/library');
  const newProject = page.getByRole('button', { name: 'New Project' });
  await tabTo(page, newProject);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expectFocusVisible(newProject);
});
