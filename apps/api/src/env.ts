import { z } from 'zod';

const schema = z
  .object({
    APP_ENV: z.enum(['development', 'staging', 'production']),
    APP_ORIGIN: z.url({ protocol: /^https?$/ }).refine((v) => new URL(v).origin === v, {
      error: 'must be an origin with no path',
    }),
  })
  .refine((v) => v.APP_ENV === 'development' || v.APP_ORIGIN.startsWith('https://'), {
    error: 'must use https outside development',
    path: ['APP_ORIGIN'],
  });

export type Config = z.infer<typeof schema>;

/** Fails loudly on a missing or malformed setting, naming the setting but never its value. */
export function parseEnv(env: unknown): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const names = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid configuration: ${names}`);
}
