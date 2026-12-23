import { defineConfig } from 'vitest/config';

// Password hashing is slow on purpose, so a busy machine can need more than the default 5 seconds.
export default defineConfig({ test: { include: ['interop/**/*.test.ts'], testTimeout: 30_000 } });
