import { AppError, EXTENSION_HEADER, EXTENSION_VERSION, LIMITS } from '@sealhand/shared';
import type { Context, MiddlewareHandler } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from './app.ts';
import { call, type Sql } from './db.ts';
import { keyedHash } from './hash.ts';

const SAFE = new Set(['GET', 'HEAD']);

/**
 * The browser extension has another origin than the site, and in Firefox a different one on every
 * computer. Its header is no proof of who is calling. It only shows that no other website is, because
 * a browser asks the API before a website may send it, and the API never agrees. So the header opens
 * what needs no account, and a request that brings any cookie is refused.
 */
function fromExtension(c: Context<AppEnv>): boolean {
  const version = c.req.header(EXTENSION_HEADER);
  const forFiles = c.req.path === '/api/shares' || c.req.path.startsWith('/api/shares/');
  if (version === undefined || !forFiles || c.req.header('cookie') !== undefined) return false;
  if (version !== EXTENSION_VERSION) throw new AppError('outdated');
  return true;
}

/** Browsers always send Origin on cross-site writes, so other sites cannot act for a user. */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const ours = c.req.header('origin') === c.get('config').APP_ORIGIN;
  if (!SAFE.has(c.req.method) && !ours && !fromExtension(c)) {
    throw new AppError('forbidden');
  }
  await next();
};

/** Reads a JSON body with a hard size limit, then checks it against its schema. */
export async function readJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.output<T>> {
  if (!req.headers.get('content-type')?.startsWith('application/json') || !req.body) {
    throw new AppError('bad_request');
  }
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let text = '';
  let size = 0;
  let value: unknown;
  try {
    for await (const chunk of req.body as ReadableStream<Uint8Array>) {
      size += chunk.length;
      if (size > LIMITS.jsonBodyBytes) throw new AppError('too_large');
      text += decoder.decode(chunk, { stream: true });
    }
    value = JSON.parse(text + decoder.decode());
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    // The parser's message can quote the body, so it is not kept as the cause.
    throw new AppError('bad_request');
  }
  return parse(schema, value);
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  // The issue list can quote the input, so only the field names are kept for the log.
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(',');
    throw new AppError('bad_request', { cause: new Error(`invalid fields: ${fields}`) });
  }
  return result.data;
}

export function bearer(header: string | undefined, schema: z.ZodType<string>): string {
  const result = schema.safeParse(/^Bearer (\S+)$/.exec(header ?? '')?.[1]);
  if (!result.success) throw new AppError('unauthenticated');
  return result.data;
}

/**
 * Identifies a network for limits without storing its address. IPv6 is cut to its /64, since
 * one customer usually holds a whole /64 and could otherwise use a new address every time.
 */
export function networkOf(address: string): string {
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
}

export async function senderHash(req: Request, secret: string): Promise<Uint8Array> {
  // Set by Cloudflare itself, so a caller cannot forge it.
  const address = req.headers.get('cf-connecting-ip') ?? 'unknown';
  return keyedHash(secret, 'network', networkOf(address));
}

export const RATE_LIMITS = {
  'code.network': { max: 10, windowSeconds: 3600 },
  'code.address': { max: 5, windowSeconds: 3600 },
  'auth.settings': { max: 60, windowSeconds: 600 },
  'auth.network': { max: 60, windowSeconds: 900 },
  'auth.attempt': { max: 10, windowSeconds: 900 },
  'auth.address': { max: 100, windowSeconds: 900 },
  /** Six digits are few, so whoever knows the password still gets only a few tries. */
  'auth.factor': { max: 10, windowSeconds: 900 },
  'auth.code_used': { max: 1, windowSeconds: 600 },
  'auth.recover': { max: 10, windowSeconds: 900 },
  'share.create': { max: 20, windowSeconds: 3600 },
  'share.peek': { max: 120, windowSeconds: 600 },
  'share.status': { max: 300, windowSeconds: 600 },
  'inbox.find': { max: 120, windowSeconds: 600 },
  'log.read': { max: 120, windowSeconds: 600 },
  'share.open': { max: 30, windowSeconds: 600 },
  'review.start': { max: 20, windowSeconds: 3600 },
  'review.renew': { max: 5, windowSeconds: 3600 },
  'share.report': { max: 10, windowSeconds: 3600 },
} as const;

export async function limit(
  sql: Sql,
  key: Uint8Array,
  action: keyof typeof RATE_LIMITS,
): Promise<void> {
  const { max, windowSeconds } = RATE_LIMITS[action];
  const [row] = await call(
    () => sql<{ wait: number }[]>`
      select api.hit_rate_limit(${key}, ${action}, ${max}, ${windowSeconds}) as wait`,
  );
  // No answer means no proof the caller is within the limit, so the request stops here.
  if (!row) throw new AppError('unavailable');
  if (row.wait > 0) throw new AppError('rate_limited', { retryAfterSeconds: row.wait });
}
