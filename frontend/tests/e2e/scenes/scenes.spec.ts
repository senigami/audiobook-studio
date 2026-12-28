import { expect, test, type Page } from '@playwright/test';
import { scenes } from '../../../src/demo/scenes/library';

const APPROVED = [
  'Add a book and chapters', 'Bring in a manuscript', 'Make a voice from samples', 'Use a cloud voice',
  'Test and tag a voice', 'Choose the narrator and characters', 'Cast a chapter', 'Render and watch progress',
  'Pause, cancel and reorder', 'Listen and fix a line', 'When a line fails', 'Teach a pronunciation',
  'Publish the audiobook', 'Add an engine',
];

/** What must be on screen when a scene ends: the result, not the button that was pressed. */
const RESULT: Record<string, (page: Page) => Promise<void>> = {
  'add-book': page => expect(page.locator('body')).toContainText('The Last Crossing'),
  'import-manuscript': page => expect(page.locator('body')).toContainText('The Ferry'),
  'voice-from-samples': page => expect(page.locator('button[aria-label^="Ferry Keeper,"]')).toContainText('XTTS'),
  'cloud-voice': page => expect(page.locator('button[aria-label^="Harbour Guide,"]')).toContainText('ElevenLabs'),
  'test-and-tag': page => expect(page.locator('button[aria-label="Remove tag ferryman"]')).toBeVisible(),
  'choose-voices': page => expect(page.locator('button[aria-label^="Narrator, Old Tom"]')).toBeVisible(),
  'cast-chapter': async (page) => {
    await expect(page.locator('[data-testid="script-span-seg-vale-2-02"]')).toHaveAttribute('style', /#c02a55/);
    await expect(page.locator('[data-testid="script-span-seg-vale-2-04"]')).toHaveAttribute('style', /#1e4fd8/);
  },
  'render-chapter': page => expect(page.locator('body')).toContainText('2 of 4 chapters rendered'),
  'queue-control': async (page) => {
    await expect(page.locator('[data-testid="queue-item-job-new-1"]')).toHaveCount(0);
    await expect(page.locator('body')).toContainText('The Long Stair');
  },
  'fix-line': page => expect(page.locator('[data-testid="line-seg-vale-1-02"]')).toContainText('A pale light'),
  'failed-line': page => expect(page.locator('body')).toContainText('2 of 4 chapters rendered'),
  pronunciation: page => expect(page.locator('body')).toContainText('Vayl'),
  publish: page => expect(page.locator('body')).toContainText('The Whispering Vale (new).m4b'),
  'add-engine': page => expect(page.locator('[data-testid="engine-row-elevenlabs"]')).toBeVisible(),
};

const player = (page: Page) => page.locator('[data-testid="scene"]');

const watch = (page: Page) => {
  const problems: string[] = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1') problems.push(`outside request ${url.href}`);
  });
  return problems;
};

test('the fourteen approved scenes exist', () => {
  expect(scenes.map(scene => scene.title)).toEqual(APPROVED);
  for (const scene of scenes) expect(scene.steps.length, scene.id).toBeGreaterThanOrEqual(3);
});

for (const scene of scenes) {
  test(`scene ${scene.id} plays to its result`, async ({ page }, info) => {
    const problems = watch(page);
    await page.addInitScript(() => {
      const log = { captions: {} as Record<string, string>, places: new Set<string>(), taps: 0, blocked: [] as unknown[] };
      (window as any).__sceneLog = log;
      window.addEventListener('demo-blocked-action', event => log.blocked.push((event as CustomEvent).detail));
      new MutationObserver((records) => {
        const step = document.querySelector('[data-testid="scene"]')?.getAttribute('data-scene-step');
        const caption = document.querySelector('[data-testid="scene-caption"]')?.textContent;
        if (step && step !== '0' && caption) log.captions[step] = caption;
        const pointer = document.querySelector<HTMLElement>('[data-testid="scene-pointer"]');
        if (pointer) log.places.add(pointer.style.transform);
        for (const record of records) {
          for (const node of Array.from(record.addedNodes)) {
            if (node instanceof Element && node.matches('[data-testid="scene-tap"]')) log.taps += 1;
          }
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await page.goto(`/index.html#/scene/${scene.id}`);
    await expect(player(page)).toHaveAttribute('data-scene-state', /done|error/, { timeout: 80_000 });
    // The caption of a failed scene names the scene, the step and the selector.
    const caption = await page.locator('[data-testid="scene-caption"]').textContent();
    expect(await player(page).getAttribute('data-scene-state'), caption ?? '').toBe('done');
    await RESULT[scene.id](page);
    if (process.env.FRAMES_DIR) await page.screenshot({ path: `${process.env.FRAMES_DIR}/${info.title.split(' ')[1]}.png` });

    const log = await page.evaluate(() => {
      const { captions, places, taps, blocked } = (window as any).__sceneLog;
      return { captions, places: places.size, taps, blocked, misses: (window as any).__demoMisses };
    });
    scene.steps.forEach((step, index) => expect(log.captions[index + 1], `step ${index + 1}`).toBe(step.caption));
    expect(log.places).toBeGreaterThan(1);
    if (scene.steps.some(step => step.act === 'click')) expect(log.taps).toBeGreaterThan(0);
    expect(log.blocked).toEqual([]);
    expect(log.misses).toEqual([]);
    expect(problems).toEqual([]);
  });
}
