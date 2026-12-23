import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['load/**/*.test.ts'],
    globalSetup: './stack/worker.ts',
    testTimeout: 60_000,
    disableConsoleIntercept: true,
  },
});
