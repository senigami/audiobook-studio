/**
 * Create New Voice stays usable while a voice preview plays.
 *
 * The player bar draws above page-level modals. With a cloud engine's voice list in the
 * modal, the bar that appears when a preview starts used to sit on top of the Create Voice
 * button at 1280x800. The button must stay wholly above the bar and answer a click.
 *
 * Re-run command (from frontend/):
 *   npx playwright test tests/e2e/a11y/new_voice_modal_player.spec.ts --project=chromium
 */

import { expect, test } from '@playwright/test';
import { engine, fulfillJson, mockShell } from './shellMocks';

// One second of silence, so the preview really loads and the bar really shows.
const silentWav = (): Buffer => {
  const samples = 8000;
  const wav = Buffer.alloc(44 + samples);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples, 40); wav.fill(128, 44);
  return wav;
};

const VOICES = Array.from({ length: 30 }, (_, index) => ({
  id: `voice-${index}`, name: `Voice ${index}`, labels: { accent: 'american' },
  preview_url: `/preview/voice-${index}.wav`, category: 'premade',
}));

test('the Create Voice button is not covered by the player bar while a preview plays', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockShell(page, {
    extraEngines: [engine('cloudy', 'Cloudy', { cloud: true, local: false, behavior: { features: ['stock_voices'] } })],
  });
  await page.route('**/api/engines/cloudy/voices', route => fulfillJson(route, { engine_id: 'cloudy', voices: VOICES }));
  await page.route('**/preview/*.wav', route => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentWav() }));

  await page.goto('/voices');
  await page.getByRole('button', { name: 'New voice' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create New Voice' });
  await dialog.getByLabel('ENGINE').selectOption('cloudy');
  await dialog.getByLabel('VOICE NAME').fill('Test voice');
  await dialog.getByRole('option', { name: /Voice 0/ }).click({ timeout: 15000 });
  await dialog.getByRole('button', { name: 'Play preview of Voice 0' }).click();

  const bar = page.getByRole('region', { name: 'Player' });
  await expect(bar).toBeVisible();
  const create = dialog.getByRole('button', { name: 'Create Voice' });
  await create.scrollIntoViewIfNeeded();
  const [barBox, createBox] = [await bar.boundingBox(), await create.boundingBox()];
  expect(createBox!.y + createBox!.height).toBeLessThanOrEqual(barBox!.y);
  // A real click: Playwright refuses when another element would receive it.
  await create.click({ trial: true, timeout: 3000 });
});
