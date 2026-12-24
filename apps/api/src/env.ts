import { z } from 'zod';

const origin = z.url({ protocol: /^https?$/ }).refine((v) => new URL(v).origin === v, {
  error: 'must be an origin with no path',
});

const LOCAL = new Set(['localhost', '127.0.0.1']);

const schema = z
  .object({
    APP_ENV: z.enum(['development', 'staging', 'production']),
    APP_ORIGIN: origin,
    DB: z.object({ connectionString: z.string().min(1) }),
    SUPABASE_URL: origin,
    SUPABASE_SECRET_KEY: z.string().min(20),
    HASH_KEY: z.string().min(32),
    /** Where reports go. Also the sender of our own emails. */
    OPERATOR_EMAIL: z.email().optional(),
    /** Without it, reports are stored as always but nobody is emailed about them. */
    BREVO_API_KEY: z.string().startsWith('xkeysib-').optional(),
  })
  .superRefine((v, ctx) => {
    if (v.APP_ENV === 'development') {
      // Development drops the Secure cookie, so a live site must not start with this setting.
      if (!LOCAL.has(new URL(v.APP_ORIGIN).hostname)) {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_ENV'],
          message: 'is development on a live site',
        });
      }
      return;
    }
    for (const name of ['APP_ORIGIN', 'SUPABASE_URL'] as const) {
      if (!v[name].startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: [name], message: 'must use https' });
      }
    }
  });

export type Config = z.infer<typeof schema>;

/** Fails loudly on a missing or malformed setting, naming the setting but never its value. */
export function parseEnv(env: unknown): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const names = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid configuration: ${names}`);
}
