import { defineConfig, devices } from '@playwright/test';

// Real end-to-end config: the real backend on a throwaway seeded data dir
// (tests/e2e/seeded/seeded_backend.py) behind the real Vite dev server. No route
// mocking of the app's APIs. Run: npx playwright test -c playwright.seeded.config.ts
// Defaults 8124 / 4174; override both to run beside another seeded run on this machine.
const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT || 8124);
const FRONTEND_PORT = Number(process.env.E2E_FRONTEND_PORT || 4174);
const python = process.env.E2E_PYTHON || '../venv/bin/python';

export default defineConfig({
  testDir: './tests/e2e/seeded',
  // The seeded data dir is shared, so specs run one at a time, in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : 'html',
  use: {
    baseURL: `http://127.0.0.1:${FRONTEND_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `${python} tests/e2e/seeded/seeded_backend.py`,
      env: { E2E_BACKEND_PORT: String(BACKEND_PORT) },
      url: `http://127.0.0.1:${BACKEND_PORT}/api/projects`,
      reuseExistingServer: false,
      timeout: 90_000,
      // Without this Playwright SIGKILLs the server and the temp data dir leaks.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${FRONTEND_PORT} --strictPort`,
      env: {
        VITE_BACKEND_URL: `http://127.0.0.1:${BACKEND_PORT}`,
        VITE_FRONTEND_PORT: String(FRONTEND_PORT),
      },
      url: `http://127.0.0.1:${FRONTEND_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
