import { createApp } from './app.ts';
import { runCleanup } from './cleanup.ts';
import { parseEnv } from './env.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled: (_event, env) => runCleanup(parseEnv(env)),
} satisfies ExportedHandler<Record<string, unknown>>;
