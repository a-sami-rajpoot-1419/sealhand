import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { createDatabase } from '@sealhand/db/testing';
import { defineConfig } from 'vitest/config';
import { fakeStorage } from './test/db/fake-storage.ts';

export default defineConfig(async () => {
  const { apiUrl, adminUrl, disconnect } = await createDatabase();
  await disconnect();
  process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB = apiUrl;
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            SUPABASE_URL: 'https://storage.test',
            SUPABASE_SECRET_KEY: 'fake-storage-key-for-tests',
            HASH_KEY: 'fake-ip-hash-key-for-tests-only-0000',
            OPERATOR_EMAIL: 'operator@example.com',
            BREVO_API_KEY: 'xkeysib-fake-key-for-tests',
            TEST_ADMIN_URL: adminUrl,
          },
          outboundService: fakeStorage(),
        },
      }),
    ],
    test: {
      include: ['test/db/**/*.test.ts'],
      fileParallelism: false,
      // When the database refuses a connection, postgres.js reports it to us and then also rejects
      // an internal promise nobody can reach. Only that one is ignored; the outage test checks ours.
      onUnhandledError: (error: { message: string; stack?: string }) =>
        !(
          error.message === 'Stream was cancelled.' &&
          error.stack?.includes('postgres/cf/polyfills.js')
        ),
    },
  };
});
