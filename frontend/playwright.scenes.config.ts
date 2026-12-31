import { defineConfig, devices } from '@playwright/test';

// The demo's scenes against a built bundle. Build first, then:
//   DEMO_DIST=<dir> npx playwright test -c playwright.scenes.config.ts
const PORT = Number(process.env.E2E_SCENES_PORT || 4175);
const dist = process.env.DEMO_DIST;
if (!dist) throw new Error('Set DEMO_DIST to a built demo folder');

export default defineConfig({
  testDir: './tests/e2e/scenes',
  // Scenes are timed by the page itself; a loaded machine slows them.
  workers: 2,
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1000, height: 700 } } }],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory "${dist}"`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: false,
    stderr: 'ignore',
  },
});
