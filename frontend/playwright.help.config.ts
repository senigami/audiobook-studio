import { defineConfig, devices } from '@playwright/test';

// Help as it ships. The app specs run the built app behind the real backend on a
// throwaway data dir; the public specs serve the repo, so docs/ sits on a subpath.
// Build first: npm run build && npm run build:demo
const APP_PORT = Number(process.env.E2E_BACKEND_PORT || 8125);
const SITE_PORT = Number(process.env.E2E_SITE_PORT || 4180);
const python = process.env.E2E_PYTHON || '../venv/bin/python';

export default defineConfig({
  testDir: './tests/e2e/help',
  workers: 1,
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1280, height: 800 } },
  projects: [
    { name: 'app', testMatch: 'app.spec.ts', use: { baseURL: `http://127.0.0.1:${APP_PORT}` } },
    { name: 'site', testMatch: 'site.spec.ts', use: { baseURL: `http://127.0.0.1:${SITE_PORT}` } },
  ],
  webServer: [
    {
      command: `${python} tests/e2e/seeded/seeded_backend.py`,
      env: { E2E_BACKEND_PORT: String(APP_PORT) },
      url: `http://127.0.0.1:${APP_PORT}/api/projects`,
      reuseExistingServer: false,
      timeout: 90_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    },
    {
      command: `python3 -m http.server ${SITE_PORT} --bind 127.0.0.1 --directory ..`,
      url: `http://127.0.0.1:${SITE_PORT}/docs/index.html`,
      reuseExistingServer: false,
      stderr: 'ignore',
    },
  ],
});
