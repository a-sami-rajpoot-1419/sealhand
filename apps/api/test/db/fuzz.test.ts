import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { errorBody } from '@sealhand/shared';
import { base64urlnopad } from '@scure/base';
import fc from 'fast-check';
import postgres from 'postgres';
import { beforeAll, expect, it } from 'vitest';
import { createApp } from '../../src/app.ts';
import { hashToken } from '../../src/hash.ts';

const app = createApp();
const text = (bytes: number): string =>
  base64urlnopad.encode(crypto.getRandomValues(new Uint8Array(bytes)));
let visitor = 0;

const password = {
  authSecret: text(32),
  settings: { salt: text(16), memory: 65536, iterations: 3 },
  sealedByPassword: text(61),
};
const share = {
  id: text(16),
  manageToken: text(32),
  linkToken: text(32),
  accessToken: text(32),
  passwordSalt: text(16),
  sealedIdentity: text(106),
  sealedLabel: text(40),
  size: 100,
  maxOpens: 1,
  receiptKey: text(32),
  ageSeconds: 3600,
};

/** Every route that reads a body, with one it would accept. ":id" is replaced as well. */
const BODIES: [method: string, path: string, body: object][] = [
  ['POST', '/shares', share],
  ['POST', '/shares/:id/complete', { sealedMetadata: text(100) }],
  ['POST', '/shares/:id/peek', { linkToken: text(32) }],
  ['POST', '/shares/:id/open', { linkToken: text(32), accessToken: text(32) }],
  ['POST', '/shares/:id/receipt', { payload: text(100), signature: text(64) }],
  [
    'POST',
    '/shares/:id/report',
    {
      linkToken: text(32),
      reason: 'other',
      details: 'x',
      contact: 'a@example.com',
      sealedKey: text(2000),
    },
  ],
  [
    'POST',
    '/inboxes/:id/items',
    { id: text(16), manageToken: text(32), sealedIdentity: text(200), size: 5 },
  ],
  ['POST', '/account/code', { email: 'a@example.com' }],
  ['POST', '/account/code/verify', { email: 'a@example.com', code: '12345678' }],
  ['POST', '/account/sign-in/settings', { email: 'a@example.com' }],
  ['POST', '/account/sign-in', { email: 'a@example.com', authSecret: text(32) }],
  [
    'POST',
    '/account',
    {
      email: 'a@example.com',
      accountRef: text(16),
      password,
      sealedByRecovery: text(61),
      recoveryToken: text(32),
      sealedIdentity: text(106),
      sealedSigningKey: text(61),
      recipient: `age1pq1${'q'.repeat(1952)}`,
      signingPublicKey: text(32),
      accepted: { terms: '2026-12-23', 'acceptable-use': '2026-12-23' },
    },
  ],
  ['POST', '/account/recover', { recoveryToken: text(32) }],
  ['POST', '/account/reset-password', { recoveryToken: text(32), password }],
  ['PUT', '/account/inbox', { id: text(16) }],
  ['POST', '/account/payees', { id: text(16), sealed: text(50) }],
];
const QUERIES = [
  ['/account/shares', 'before'],
  ['/account/inbox/items', 'before'],
  ['/receipts/checkpoints', 'before'],
  ['/receipts/log', 'after'],
  ['/account/shares/:id/receipts', 'x'],
  ['/shares/:id/parts/:id', 'x'],
] as const;

let session = '';
/** The person every request below is signed in as. */
beforeAll(async () => {
  const { TEST_ADMIN_URL } = env as unknown as { TEST_ADMIN_URL: string };
  const admin = postgres(TEST_ADMIN_URL, { max: 1, fetch_types: false });
  const user = crypto.randomUUID();
  session = text(32);
  await admin`insert into auth.users (id) values (${user})`;
  await admin`insert into app.profiles (user_id, email_hash)
    values (${user}, ${crypto.getRandomValues(new Uint8Array(32))})`;
  await admin`insert into app.sessions (token_hash, user_id, level, expires_at)
    values (${await hashToken(session)}, ${user}, 'full', now() + interval '1 hour')`;
});

async function ask(method: string, path: string, body?: string): Promise<string> {
  const ctx = createExecutionContext();
  visitor++;
  const headers = {
    origin: 'http://localhost:5173',
    cookie: `session=${session}`,
    authorization: `Bearer ${text(32)}`,
    'content-type': 'application/json',
    'cf-connecting-ip': `10.${(visitor >> 16) & 255}.${(visitor >> 8) & 255}.${visitor & 255}`,
  };
  const init = { method, headers, ...(body !== undefined && { body }) };
  const response = await app.request(`/api${path}`, init, env, ctx);
  const reply = await response.text();
  await waitOnExecutionContext(ctx);
  if (response.ok) return 'ok';
  // Every failure must be one we chose. "internal" means that something was not expected.
  const { code } = errorBody.parse(JSON.parse(reply)).error;
  expect(code, `${method} ${path} ${body ?? ''}`).not.toBe('internal');
  expect(response.status, `${method} ${path} ${body ?? ''}`).toBeLessThan(500);
  return code;
}

const base64ish = fc.string({
  unit: fc.constantFrom(...Array.from('ABCDwxyz0189-_')),
  minLength: 1,
  maxLength: 1500,
});
const odd = fc.oneof(
  fc.constantFrom<unknown>(
    '\u0000',
    'a\u0000b',
    '\ud800',
    "'; drop table app.shares; --",
    '${7*7}',
    '__proto__',
    -1,
    0,
    0.5,
    1e308,
    Number.MAX_SAFE_INTEGER,
    null,
    [],
    {},
    true,
  ),
  base64ish,
  fc.string({ unit: 'binary', maxLength: 300 }),
  fc.jsonValue(),
);

/** One character or one step away from a good value, which gets past the first checks. */
function nearly(good: unknown, pick: number): unknown {
  if (typeof good === 'number') return good + (pick % 7) - 3;
  if (typeof good !== 'string') return good;
  const at = pick % good.length;
  const character = 'AZaz09-_ .\u0000\u202e'.charAt(pick % 12);
  return good.slice(0, at) + character + good.slice(at + 1);
}

it('hostile values in any field are refused, never a crash', async () => {
  const seen = new Set<string>();
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...BODIES),
      fc.nat(),
      odd,
      fc.constantFrom('body', 'field', 'nearly', 'nearly'),
      async ([method, path, body], pick, value, change) => {
        const names = Object.keys(body);
        const name = names[pick % names.length] ?? '';
        const good: unknown = (body as Record<string, unknown>)[name];
        const field = change === 'nearly' ? nearly(good, pick) : value;
        // A new id each time, or every file after the first would only be a conflict.
        const fresh = 'id' in body ? { ...body, id: text(16) } : body;
        const changed: unknown = change === 'body' ? value : { ...fresh, [name]: field };
        const address = path.replace(':id', text(16));
        seen.add(await ask(method, address, JSON.stringify(changed)));
      },
    ),
    { numRuns: 300 },
  );
  // Without this the test could pass by never getting past the first check.
  expect([...seen]).toEqual(expect.arrayContaining(['ok', 'bad_request', 'not_found']));
}, 120_000);

it('sealed values of every length are stored or refused', async () => {
  for (let length = 40; length < 60; length++) {
    for (const last of ['A', 'B', '_']) {
      const sealedIdentity = `${'A'.repeat(length - 1)}${last}`;
      const body = { ...share, id: text(16), sealedIdentity };
      await ask('POST', '/shares', JSON.stringify(body));
    }
  }
}, 60_000);

it('bodies that are not JSON are refused', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...BODIES),
      fc.string({ unit: 'binary', maxLength: 500 }),
      async ([method, path], body) => {
        expect(await ask(method, path.replace(':id', text(16)), body)).not.toBe('ok');
      },
    ),
    { numRuns: 300 },
  );
}, 60_000);

it('hostile addresses are refused', async () => {
  const strange = fc.oneof(
    fc.string({ unit: 'binary', minLength: 1, maxLength: 60 }),
    fc.constantFrom('0000-01-01T00:00:00Z', '9999-12-31T23:59:59Z', '99999999999999999999', '-1'),
  );
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...QUERIES),
      strange,
      fc.boolean(),
      async ([path, name], value, inPath) => {
        // encodeURIComponent throws on half a character, which no browser can send either.
        const safe = encodeURIComponent(value.toWellFormed());
        await ask(
          'GET',
          inPath
            ? path.replace(':id', safe)
            : `${path.replaceAll(':id', text(16))}?${name}=${safe}`,
        );
      },
    ),
    { numRuns: 400 },
  );
}, 60_000);
