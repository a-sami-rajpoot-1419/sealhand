import { defineConfig, devices } from '@playwright/test';
import site from './playwright.config.ts';

/** Drives the browser extension against the same site and API as the other browser tests. */
export default defineConfig({
  ...site,
  testDir: './extension',
  // Each test starts a browser of its own.
  workers: 2,
  projects: [
    { name: 'chromium', testMatch: 'chromium.spec.ts', use: devices['Desktop Chrome'] },
    { name: 'firefox', testMatch: 'firefox.spec.ts', use: devices['Desktop Firefox'] },
  ],
});
