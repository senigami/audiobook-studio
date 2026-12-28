import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { scenes } from '../../../src/demo/scenes/library';

const APPROVED = [
  'Add a book and chapters', 'Bring in a manuscript', 'Make a voice from samples', 'Use a cloud voice',
  'Test and tag a voice', 'Choose the narrator and characters', 'Cast a chapter', 'Render and watch progress',
  'Pause, cancel and reorder', 'Listen and fix a line', 'When a line fails', 'Teach a pronunciation',
  'Publish the audiobook', 'Add an engine',
];

/** What must be on screen when a scene ends: the result, not the button that was pressed. */
const RESULT: Record<string, (stage: FrameLocator) => Promise<void>> = {
  'add-book': stage => expect(stage.locator('body')).toContainText('The Last Crossing'),
  'import-manuscript': stage => expect(stage.locator('body')).toContainText('The Ferry'),
  'voice-from-samples': stage => expect(stage.locator('button[aria-label^="Ferry Keeper,"]')).toContainText('XTTS'),
  'cloud-voice': stage => expect(stage.locator('button[aria-label^="Harbour Guide,"]')).toContainText('ElevenLabs'),
  'test-and-tag': stage => expect(stage.locator('button[aria-label="Remove tag ferryman"]')).toBeVisible(),
  'choose-voices': stage => expect(stage.locator('button[aria-label^="Narrator, Old Tom"]')).toBeVisible(),
  'cast-chapter': async (stage) => {
    await expect(stage.locator('[data-testid="script-span-seg-vale-2-02"]')).toHaveAttribute('style', /#c02a55/);
    await expect(stage.locator('[data-testid="script-span-seg-vale-2-04"]')).toHaveAttribute('style', /#1e4fd8/);
  },
  'render-chapter': stage => expect(stage.locator('body')).toContainText('2 of 4 chapters rendered'),
  'queue-control': async (stage) => {
    await expect(stage.locator('[data-testid="queue-item-job-new-1"]')).toHaveCount(0);
    await expect(stage.getByRole('status').filter({ hasText: 'The Long Stair completed.' })).toBeAttached();
  },
  'fix-line': stage => expect(stage.locator('[data-testid="line-seg-vale-1-02"]')).toContainText('A pale light'),
  'failed-line': stage => expect(stage.locator('[data-testid="failed-lines-banner"]')).toHaveCount(0),
  pronunciation: stage => expect(stage.locator('body')).toContainText('Vayl'),
  publish: stage => expect(stage.locator('body')).toContainText('The Whispering Vale (new).m4b'),
  'add-engine': stage => expect(stage.locator('[data-testid="engine-status-elevenlabs"]')).toHaveText('Ready'),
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
  test(`scene ${scene.id} plays to its result`, async ({ page }) => {
    const problems = watch(page);
    // Runs in the page and in the stage frame: each keeps what it can see.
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
    await RESULT[scene.id](page.frameLocator('iframe[title="Scene"]'));

    const read = () => {
      const { captions, places, taps, blocked } = (window as any).__sceneLog;
      return { captions, places: places.size, taps, blocked, misses: (window as any).__demoMisses };
    };
    const captions = (await page.evaluate(read)).captions;
    const log = await page.frames().find(frame => frame.url().includes('stage=1'))!.evaluate(read);
    scene.steps.forEach((step, index) => expect(captions[index + 1], `step ${index + 1}`).toBe(step.caption));
    expect(log.places).toBeGreaterThan(1);
    if (scene.steps.some(step => step.act === 'click')) expect(log.taps).toBeGreaterThan(0);
    expect(log.blocked).toEqual([]);
    expect(log.misses).toEqual([]);
    expect(problems).toEqual([]);
  });
}
