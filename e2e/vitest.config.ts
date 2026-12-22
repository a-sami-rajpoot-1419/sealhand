import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['stack/**/*.test.ts'],
    globalSetup: './stack/worker.ts',
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
