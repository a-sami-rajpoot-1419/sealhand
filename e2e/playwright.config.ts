import { defineConfig, devices } from '@playwright/test';

const PORT = 8798;
const origin = `http://localhost:${PORT}`;
// Firefox stops a background worker that looks idle after 30 seconds. A shorter wait lets a test
// see, within seconds, whether a long download survives that.
const firefox = {
  ...devices['Desktop Firefox'],
  launchOptions: {
    firefoxUserPrefs: {
      'dom.serviceWorkers.idle_timeout': 4000,
      'dom.serviceWorkers.idle_extended_timeout': 1000,
    },
  },
};
const phone = { width: 360, height: 740 };

/** Drives the built site, served by the real Worker, against the local Supabase. */
export default defineConfig({
  testDir: './browser',
  globalSetup: './browser/setup.ts',
  fullyParallel: true,
  workers: 4,
  forbidOnly: Boolean(process.env.CI),
  // A test that only passes on a second try is reported as flaky, not hidden.
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: origin, trace: 'retain-on-failure' },
  webServer: {
    command: `pnpm exec wrangler dev --port ${PORT} --var APP_ORIGIN:${origin}`,
    cwd: '../apps/api',
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: firefox },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'chromium-phone', use: { ...devices['Pixel 7'], viewport: phone } },
    { name: 'webkit-phone', use: { ...devices['iPhone 15'], viewport: phone } },
    // Firefox has no phone emulation, so only the screen size changes.
    { name: 'firefox-phone', use: { ...firefox, viewport: phone } },
  ],
});
