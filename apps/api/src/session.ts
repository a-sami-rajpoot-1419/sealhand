import { AppError } from '@sealhand/shared';
import { base64urlnopad } from '@scure/base';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from './app.ts';
import { call, type Sql } from './db.ts';
import { hashToken } from './hash.ts';

const LIFETIME = { verified: 15 * 60, full: 14 * 24 * 60 * 60 } as const;
type Level = keyof typeof LIFETIME;

/**
 * The __Host- prefix makes browsers refuse a cookie set by a subdomain or without HTTPS. Local
 * development has no HTTPS, and Safari then drops Secure cookies, so it uses a plain one.
 */
export function cookie(c: Context<AppEnv>, name: 'session' | 'review' = 'session') {
  const secure = c.get('config').APP_ENV !== 'development';
  return {
    name: secure ? `__Host-${name}` : name,
    options: { path: '/', httpOnly: true, secure, sameSite: 'Strict' },
  } as const;
}

export async function startSession(
  c: Context<AppEnv>,
  sql: Sql,
  userId: string,
  level: Level,
): Promise<Uint8Array> {
  const token = base64urlnopad.encode(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await hashToken(token);
  const maxAge = LIFETIME[level];
  await call(() => sql`select api.start_session(${userId}, ${hash}, ${level}, ${maxAge})`);
  // A new sign-in always gets a new token, and the one it replaces stops working.
  const previous = await optionalSession(c);
  if (previous) await call(() => sql`select api.end_session(${previous})`);
  const { name, options } = cookie(c);
  setCookie(c, name, token, { ...options, maxAge });
  return hash;
}

export async function endSession(c: Context<AppEnv>, sql: Sql): Promise<void> {
  const hash = await optionalSession(c);
  if (hash) await call(() => sql`select api.end_session(${hash})`);
  const { name, options } = cookie(c);
  deleteCookie(c, name, options);
}

/** The hash of the visitor's session token. Only the database can say whether it is valid. */
export async function optionalSession(c: Context<AppEnv>): Promise<Uint8Array | null> {
  const token = getCookie(c, cookie(c).name);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? hashToken(token) : null;
}

export async function requireSession(c: Context<AppEnv>): Promise<Uint8Array> {
  const hash = await optionalSession(c);
  if (!hash) throw new AppError('unauthenticated');
  return hash;
}

export async function sessionUser(sql: Sql, session: Uint8Array, level: Level): Promise<string> {
  const [row] = await call(
    () => sql<{ id: string }[]>`select api.session_user_id(${session}, ${level}) as id`,
  );
  if (!row) throw new AppError('unauthenticated');
  return row.id;
}
