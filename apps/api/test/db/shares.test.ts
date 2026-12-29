import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import {
  errorBody,
  LIMITS,
  openShareResponse,
  peekShareResponse,
  shareStatusResponse,
} from '@sealhand/shared';
import { base16, base64urlnopad } from '@scure/base';
import postgres from 'postgres';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.ts';
import { runCleanup } from '../../src/cleanup.ts';
import { parseEnv } from '../../src/env.ts';

const ORIGIN = 'http://localhost:5173';
const app = createApp();
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const toBase64Url = (bytes: Uint8Array): string => base64urlnopad.encode(bytes);

/** Opaque values shaped like the browser's. The Worker never sees anything it could decrypt. */
const newLink = () => ({
  shareId: toBase64Url(randomBytes(16)),
  sealedIdentity: randomBytes(106),
  tokens: { linkToken: toBase64Url(randomBytes(32)), accessToken: toBase64Url(randomBytes(32)) },
});
type NewLink = ReturnType<typeof newLink>;
let visitor = 0;
const newAddress = (): string => `198.51.${Math.floor(++visitor / 250)}.${visitor % 250}`;

interface Call {
  json?: unknown;
  body?: BodyInit;
  token?: string;
  ip?: string;
  headers?: Record<string, string>;
}

async function call(method: string, path: string, options: Call = {}): Promise<Response> {
  const ctx = createExecutionContext();
  const headers: Record<string, string> = {
    origin: ORIGIN,
    'cf-connecting-ip': options.ip ?? newAddress(),
    ...(options.token && { authorization: `Bearer ${options.token}` }),
    ...(options.json !== undefined && { 'content-type': 'application/json' }),
    ...options.headers,
  };
  const body = options.json === undefined ? options.body : JSON.stringify(options.json);
  const init = { method, headers, ...(body !== undefined && { body }) };
  const response = await app.request(`/api${path}`, init, env, ctx);
  const copy = new Response(response.body && (await response.arrayBuffer()), response);
  await waitOnExecutionContext(ctx);
  return copy;
}

async function code(response: Response): Promise<string> {
  return errorBody.parse(await response.json()).error.code;
}

function admin(): postgres.Sql {
  const { TEST_ADMIN_URL } = env as unknown as { TEST_ADMIN_URL: string };
  return postgres(TEST_ADMIN_URL, { max: 1, fetch_types: false });
}

interface Sent {
  link: NewLink;
  manageToken: string;
  bytes: Uint8Array;
}

function shareBody(link: NewLink, manageToken: string, size: number, extra: object = {}) {
  return {
    id: link.shareId,
    manageToken,
    ...link.tokens,
    sealedIdentity: toBase64Url(link.sealedIdentity),
    size,
    ageSeconds: 3600,
    ...extra,
  };
}

async function sendFile(size: number, extra: object = {}): Promise<Sent> {
  const bytes = new Uint8Array(size).fill(42);
  bytes[size - 1] = 7;
  const link = newLink();
  const manageToken = toBase64Url(randomBytes(32));
  const created = await call('POST', '/shares', {
    json: shareBody(link, manageToken, bytes.length, extra),
  });
  expect(created.status).toBe(201);
  for (let part = 0; part * LIMITS.partBytes < bytes.length; part++) {
    const body = bytes.slice(part * LIMITS.partBytes, (part + 1) * LIMITS.partBytes);
    const put = await call('PUT', `/shares/${link.shareId}/parts/${part}`, {
      body,
      token: manageToken,
      headers: { 'content-length': String(body.length) },
    });
    expect(put.status).toBe(204);
  }
  const done = await call('POST', `/shares/${link.shareId}/complete`, {
    json: { sealedMetadata: toBase64Url(randomBytes(200)) },
    token: manageToken,
  });
  expect(done.status).toBe(204);
  return { link, manageToken, bytes };
}

const openIt = (link: NewLink, tokens = link.tokens, ip?: string) =>
  call('POST', `/shares/${link.shareId}/open`, { json: tokens, ...(ip && { ip }) });

afterEach(() => fetch('https://storage.test/__up'));

describe('sending and opening', () => {
  it('delivers a two-part file end to end, once', async () => {
    const { link, bytes } = await sendFile(6 * 1024 * 1024, { maxOpens: 1 });
    const { linkToken } = link.tokens;
    const peek = await call('POST', `/shares/${link.shareId}/peek`, { json: { linkToken } });
    expect(peekShareResponse.parse(await peek.json())).toMatchObject({ opensLeft: 1 });

    const opened = openShareResponse.parse(await (await openIt(link)).json());
    expect(opened.partCount).toBe(2);
    const parts = [];
    for (let part = 0; part < opened.partCount; part++) {
      const got = await call('GET', `/shares/${link.shareId}/parts/${part}`, {
        token: opened.grantToken,
      });
      expect(got.status).toBe(200);
      parts.push(await got.arrayBuffer());
    }
    expect(opened.sealedIdentity).toBe(toBase64Url(link.sealedIdentity));
    const received = new Uint8Array(await new Blob(parts).arrayBuffer());
    expect(received.length).toBe(bytes.length);
    expect(received.every((byte, i) => byte === bytes[i])).toBe(true);

    const again = await openIt(link);
    expect(again.status).toBe(410);
    expect(await code(again)).toBe('gone');
  }, 30_000);

  it('stores tokens only as hashes', async () => {
    const { link, manageToken } = await sendFile(10);
    const rows =
      await admin()`select to_jsonb(s)::text as row from app.shares s where id = ${link.shareId}`;
    const row = String(rows[0]?.row);
    const { linkToken, accessToken } = link.tokens;
    for (const secret of [linkToken, accessToken, manageToken]) {
      expect(row).not.toContain(secret);
      expect(row).not.toContain(base16.encode(new TextEncoder().encode(secret)).toLowerCase());
    }
  });

  it('counts wrong passwords, then locks and says for how long', async () => {
    const { link } = await sendFile(10);
    const wrong = { ...link.tokens, accessToken: toBase64Url(randomBytes(32)) };
    for (let i = 0; i < 5; i++)
      expect(await code(await openIt(link, wrong))).toBe('wrong_password');
    const locked = await openIt(link);
    expect(locked.status).toBe(423);
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('tells the sender what became of the link, and nobody else', async () => {
    const { link, manageToken } = await sendFile(10, { maxOpens: 1 });
    const status = (token: string) => call('GET', `/shares/${link.shareId}/status`, { token });
    const now = async () => shareStatusResponse.parse(await (await status(manageToken)).json());
    expect(await now()).toMatchObject({ state: 'ready', opens: 0, maxOpens: 1 });
    await openIt(link);
    expect(await now()).toMatchObject({ state: 'consumed', opens: 1 });
    expect((await status(toBase64Url(randomBytes(32)))).status).toBe(404);
    expect((await status(link.tokens.linkToken)).status).toBe(404);
    expect((await call('GET', `/shares/${link.shareId}/status`)).status).toBe(401);
  });

  it('answers the same for a missing link and a wrong link token', async () => {
    const { link } = await sendFile(10);
    const linkToken = toBase64Url(randomBytes(32));
    const missing = toBase64Url(randomBytes(16));
    for (const id of [link.shareId, missing]) {
      const response = await call('POST', `/shares/${id}/peek`, { json: { linkToken } });
      expect(response.status).toBe(404);
    }
  });

  it('lets only the sender revoke', async () => {
    const { link, manageToken } = await sendFile(10);
    const path = `/shares/${link.shareId}`;
    const stranger = toBase64Url(randomBytes(32));
    expect((await call('DELETE', path, { token: stranger })).status).toBe(404);
    expect((await call('DELETE', path)).status).toBe(401);
    expect((await call('DELETE', path, { token: manageToken })).status).toBe(204);
    expect((await openIt(link)).status).toBe(410);
  });
});

/**
 * Installed extensions are updated late or never, so what version 1 sends and reads is written out
 * here and must keep working. If this test has to change, version 1 must be refused as outdated.
 */
describe('version 1 of the browser extension', () => {
  const headers = {
    origin: 'moz-extension://3f0c1d6e-5b7a-4c7e-9d59-0a1b2c3d4e5f',
    'sealhand-extension': '1',
  };

  it('sends, follows, opens and stops a file', async () => {
    const link = newLink();
    const { linkToken, accessToken } = link.tokens;
    const manageToken = toBase64Url(randomBytes(32));
    const path = `/shares/${link.shareId}`;
    const created = await call('POST', '/shares', {
      headers,
      json: {
        id: link.shareId,
        manageToken,
        linkToken,
        accessToken,
        passwordSalt: toBase64Url(randomBytes(16)),
        sealedIdentity: toBase64Url(link.sealedIdentity),
        size: 3,
        maxOpens: 1,
        ageSeconds: 3600,
      },
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ expiresAt: expect.any(String) as string });

    const body = new Uint8Array([1, 2, 3]);
    const put = await call('PUT', `${path}/parts/0`, {
      headers: { ...headers, 'content-length': '3' },
      token: manageToken,
      body,
    });
    expect(put.status).toBe(204);
    const sealedMetadata = toBase64Url(randomBytes(200));
    const json = { sealedMetadata };
    const done = await call('POST', `${path}/complete`, { headers, token: manageToken, json });
    expect(done.status).toBe(204);

    const peek = await call('POST', `${path}/peek`, { headers, json: { linkToken } });
    expect(await peek.json()).toMatchObject({
      passwordSalt: expect.any(String) as string,
      size: 3,
      expiresAt: expect.any(String) as string,
      opensLeft: 1,
      lockedForSeconds: 0,
      receipt: false,
    });
    const opened = await call('POST', `${path}/open`, {
      headers,
      json: { linkToken, accessToken },
    });
    const reply = await opened.json<{ grantToken: string }>();
    expect(reply).toMatchObject({
      grantToken: expect.any(String) as string,
      sealedIdentity: toBase64Url(link.sealedIdentity),
      sealedMetadata,
      size: 3,
      partCount: 1,
    });
    const part = await call('GET', `${path}/parts/0`, { headers, token: reply.grantToken });
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(body);

    const status = await call('GET', `${path}/status`, { headers, token: manageToken });
    expect(await status.json()).toMatchObject({
      state: 'consumed',
      opens: 1,
      maxOpens: 1,
      expiresAt: expect.any(String) as string,
    });
    const report = { linkToken, reason: 'other' };
    expect((await call('POST', `${path}/report`, { headers, json: report })).status).toBe(204);
    expect((await call('DELETE', path, { headers, token: manageToken })).status).toBe(204);
  });

  it('gets the limits of someone without an account', async () => {
    const send = (size: number, ageSeconds: number) => {
      const json = shareBody(newLink(), toBase64Url(randomBytes(32)), size, { ageSeconds });
      return call('POST', '/shares', { headers, json });
    };
    expect((await send(LIMITS.anonymous.fileBytes + 2 * LIMITS.partBytes, 3600)).status).toBe(413);
    expect((await send(10, LIMITS.anonymous.maxAgeSeconds + 1)).ok).toBe(false);
    expect((await send(10, LIMITS.anonymous.maxAgeSeconds)).status).toBe(201);
  });
});

describe('protection', () => {
  it('refuses writes from other sites', async () => {
    for (const origin of ['https://evil.test', 'null', '']) {
      const response = await call('POST', '/shares', { json: {}, headers: { origin } });
      expect(response.status).toBe(403);
    }
  });

  it.each([
    ['not json', { body: '{', headers: { 'content-type': 'application/json' } }, 400],
    ['wrong type', { body: '{}', headers: { 'content-type': 'text/plain' } }, 400],
    ['unknown field', { json: { admin: true } }, 400],
    ['huge body', { json: { id: 'x'.repeat(70_000) } }, 413],
  ])('rejects %s', async (_name, options, status) => {
    expect((await call('POST', '/shares', options)).status).toBe(status);
  });

  it.each(["' or 1=1 --", '../../etc/passwd', 'a'.repeat(500), '%00', '<script>'])(
    'treats %j as a bad id, never as SQL or a path',
    async (id) => {
      const json = { linkToken: toBase64Url(randomBytes(32)) };
      const path = `/shares/${encodeURIComponent(id)}/peek`;
      expect([400, 404]).toContain((await call('POST', path, { json })).status);
    },
  );

  it('refuses a part whose size differs from the reservation', async () => {
    const link = newLink();
    const token = toBase64Url(randomBytes(32));
    await call('POST', '/shares', { json: shareBody(link, token, 1000) });
    const response = await call('PUT', `/shares/${link.shareId}/parts/0`, {
      body: new Uint8Array(999),
      token,
      headers: { 'content-length': '999' },
    });
    expect(response.status).toBe(400);
  });

  it('limits one network, including across an IPv6 block', async () => {
    const { link } = await sendFile(10);
    const { linkToken } = link.tokens;
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) {
      const wrong = { linkToken, accessToken: link.tokens.accessToken };
      statuses.push((await openIt(link, wrong, `2001:db8:1:2::${i.toString(16)}`)).status);
    }
    expect(statuses.slice(0, 30)).not.toContain(429);
    expect(statuses.slice(30)).toEqual([429, 429]);
  });
});

describe('when something is down', () => {
  it('reports a storage outage and lets the upload be retried', async () => {
    const link = newLink();
    const token = toBase64Url(randomBytes(32));
    await call('POST', '/shares', { json: shareBody(link, token, 100) });
    const put = () =>
      call('PUT', `/shares/${link.shareId}/parts/0`, {
        body: new Uint8Array(100),
        token,
        headers: { 'content-length': '100' },
      });
    await fetch('https://storage.test/__down');
    const failed = await put();
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain('outage');
    await fetch('https://storage.test/__up');
    expect((await put()).status).toBe(204);
  });

  it('leaves nothing behind when a part arrives after its file was cleaned up', async () => {
    const link = newLink();
    const token = toBase64Url(randomBytes(32));
    await call('POST', '/shares', { json: shareBody(link, token, 100) });
    await fetch('https://storage.test/__hold');
    const late = call('PUT', `/shares/${link.shareId}/parts/0`, {
      body: new Uint8Array(100),
      token,
      headers: { 'content-length': '100' },
    });
    // Lets the upload pass its first check before the file is stopped.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await call('DELETE', `/shares/${link.shareId}`, { token });
    await runCleanup(parseEnv(env));
    await fetch('https://storage.test/__release');
    expect((await late).status).toBe(404);
    const keys = await (await fetch('https://storage.test/__keys')).json<string[]>();
    expect(keys).not.toContain(`${link.shareId}/0`);
  });

  it('says to try again when the database has no connection left', async () => {
    const sql = admin();
    const [name] = await sql<{ name: string }[]>`select current_database() as name`;
    await sql.unsafe(`alter database ${name?.name ?? ''} connection limit 0`);
    try {
      const link = newLink();
      const { linkToken } = link.tokens;
      const path = `/shares/${link.shareId}/peek`;
      const response = await call('POST', path, { json: { linkToken } });
      expect(response.status).toBe(503);
      expect(await code(response)).toBe('unavailable');
    } finally {
      await sql.unsafe(`alter database ${name?.name ?? ''} connection limit -1`);
    }
  });

  it('reports a database outage without detail', async () => {
    const broken = { ...env, DB: { connectionString: 'postgres://u:hunter2@127.0.0.1:1/x' } };
    const ctx = createExecutionContext();
    const init = {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ linkToken: toBase64Url(randomBytes(32)) }),
    };
    const id = toBase64Url(randomBytes(16));
    const response = await app.request(`/api/shares/${id}/peek`, init, broken, ctx);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/hunter2|127\.0\.0\.1/);
  });
});

describe('reports', () => {
  it('are taken from people who hold the link, and only a few per network', async () => {
    const { link } = await sendFile(10);
    const path = `/shares/${link.shareId}/report`;
    const { linkToken } = link.tokens;
    const good = { linkToken, reason: 'malware', details: 'It ran a program.' };
    expect((await call('POST', path, { json: good })).status).toBe(204);
    expect((await call('POST', path, { json: { reason: 'malware' } })).status).toBe(401);
    const guess = { ...good, linkToken: toBase64Url(randomBytes(32)) };
    expect((await call('POST', path, { json: guess })).status).toBe(404);
    for (const bad of [
      { reason: 'boring' },
      { details: 'x'.repeat(2001) },
      { contact: 'me' },
      { sealedKey: '#' },
    ]) {
      expect((await call('POST', path, { json: { ...good, ...bad } })).status).toBe(400);
    }
    const sealedKey = toBase64Url(randomBytes(2000));
    expect((await call('POST', path, { json: { ...good, sealedKey } })).status).toBe(204);
    const kept = await admin()`
      select encode(sealed_key, 'hex') as key from app.abuse_reports
      where share_id = ${link.shareId} and sealed_key is not null`;
    expect(kept).toHaveLength(1);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await call('POST', path, { json: good, ip: '192.0.2.9' })).status);
    }
    expect(statuses.at(-2)).toBe(204);
    expect(statuses.at(-1)).toBe(429);
  });
});

interface Email {
  to: { email: string }[];
  subject: string;
  textContent: string;
  htmlContent: string;
}

const emails = async (): Promise<Email[]> =>
  (await fetch('https://storage.test/__emails')).json<Email[]>();

describe('the email about a report', () => {
  /** A one-time file that was already opened, then reported with its key. */
  async function reported(): Promise<{ sent: Sent; token: string; email: Email }> {
    await emails();
    const sent = await sendFile(1000, { maxOpens: 1 });
    expect((await openIt(sent.link)).status).toBe(200);
    const json = {
      linkToken: sent.link.tokens.linkToken,
      reason: 'fraud',
      details:
        'Fake bank page.\nReview it: https://evil.example\u001b[2J\n<a href="https://evil.example">Review</a> {{ x }} {% y %}',
      contact: 'ana@example.com',
      sealedKey: toBase64Url(randomBytes(2000)),
    };
    const path = `/shares/${sent.link.shareId}/report`;
    const ip = newAddress();
    expect((await call('POST', path, { json, ip })).status).toBe(204);
    expect((await call('POST', path, { json, ip })).status).toBe(204);
    const [email, ...more] = await emails();
    expect(more).toEqual([]);
    const token = /\/review#([A-Za-z0-9_-]{43})/.exec(email?.textContent ?? '')?.[1];
    if (!email || !token) throw new Error('no email with a link');
    return { sent, token, email };
  }

  async function start(token: string): Promise<string> {
    const response = await call('POST', '/review/start', { json: { token } });
    expect(response.status).toBe(204);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^review=.*Max-Age=3600; Path=\/; HttpOnly; SameSite=Strict/);
    return cookie.split(';')[0] ?? '';
  }

  it('says what was reported, and marks what a stranger wrote', async () => {
    const { sent, email } = await reported();
    expect(email.to).toEqual([{ email: 'operator@example.com' }]);
    expect(email.subject).toMatch(
      /^Report: fraud or a scam \(\d{1,2} \w{3,4} \d{4}, \d\d:\d\d UTC\)$/,
    );
    expect(email.textContent).toContain('> Fake bank page.\n> Review it: https://evil.example [2J');
    expect(email.textContent).toContain('Opened: 1 time\nIts link now: Used up');
    expect(email.textContent).toContain('> ana@example.com');
    expect(email.textContent).toContain('Can be opened: Yes, once.');
    expect(email.textContent).not.toContain(sent.link.shareId);
  });

  it('shows what a stranger wrote as it is, never as a link, a picture or a template', async () => {
    const { email, token } = await reported();
    expect(email.htmlContent).toContain(
      '&lt;a href=&quot;https://evil.example&quot;&gt;Review&lt;/a&gt; (( x )) (% y %)</div>',
    );
    // Our button is the only link, and there is nothing that loads from elsewhere.
    expect(email.htmlContent.match(/<a [^>]*href="[^"]*"/g)).toEqual([
      `<a href="${ORIGIN}/review#${token}"`,
    ]);
    expect(email.htmlContent).not.toMatch(/<(img|script|link|iframe|form)|url\(/i);
    expect(email.textContent + email.htmlContent).not.toMatch(/[{}]/);
  });

  it('starts one review, which opens a used-up file once and then removes it', async () => {
    const { sent, token } = await reported();
    const cookie = await start(token);
    const again = await call('POST', '/review/start', { json: { token } });
    expect(await code(again)).toBe('gone');
    const headers = { cookie };
    expect((await call('GET', '/review')).status).toBe(401);
    const details = await (await call('GET', '/review', { headers })).json();
    expect(details).toMatchObject({
      shareId: sent.link.shareId,
      state: 'consumed',
      canOpen: true,
      checked: false,
      reports: [{ reason: 'fraud', contact: 'ana@example.com' }],
    });
    const file = await call('GET', '/review/parts/0', { headers });
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(sent.bytes);
    expect((await call('POST', '/review/opened', { headers })).status).toBe(204);
    expect((await call('GET', '/review/parts/0', { headers })).status).toBe(410);
    const action = { action: 'remove_and_block' };
    expect((await call('POST', '/review/decide', { headers, json: action })).status).toBe(204);
    expect((await call('GET', '/review', { headers })).status).toBe(401);
    const status = await call('GET', `/shares/${sent.link.shareId}/status`, {
      token: sent.manageToken,
    });
    expect(shareStatusResponse.parse(await status.json()).state).toBe('removed');
  });

  it('can be sent again once, only to the operator, and only after the link was used', async () => {
    const { token } = await reported();
    const renew = (value: string) => call('POST', '/review/renew', { json: { token: value } });
    expect((await renew(token)).status).toBe(204);
    expect((await renew(toBase64Url(randomBytes(32)))).status).toBe(204);
    expect(await emails()).toEqual([]);
    await start(token);
    await renew(token);
    await renew(token);
    const sent = await emails();
    expect(sent.map(({ to }) => to)).toEqual([[{ email: 'operator@example.com' }]]);
    expect(sent[0]?.textContent).not.toContain(token);
  });
});

describe('cleanup', () => {
  const keys = async (): Promise<string[]> =>
    (await fetch('https://storage.test/__keys')).json<string[]>();
  const clean = async (): Promise<void> => {
    await runCleanup(parseEnv(env));
  };

  it('deletes stored parts, and tries again after an outage', async () => {
    const { link, manageToken } = await sendFile(10);
    const { link: live } = await sendFile(10);
    await call('DELETE', `/shares/${link.shareId}`, { token: manageToken });
    await fetch('https://storage.test/__down');
    await clean();
    await fetch('https://storage.test/__up');
    expect(await keys()).toContain(`${link.shareId}/0`);
    await clean();
    expect(await keys()).not.toContain(`${link.shareId}/0`);
    expect(await keys()).toContain(`${live.shareId}/0`);
  });

  it('keeps up with many small files in one run, and frees their space', async () => {
    const used = async () =>
      Number((await admin()`select bytes from app.usage where metric = 'storage'`)[0]?.bytes);
    await clean();
    const before = await used();
    const sent = await Promise.all(Array.from({ length: 40 }, () => sendFile(10)));
    await Promise.all(
      sent.map(({ link, manageToken }) =>
        call('DELETE', `/shares/${link.shareId}`, { token: manageToken }),
      ),
    );
    await clean();
    const left = await keys();
    expect(sent.filter(({ link }) => left.includes(`${link.shareId}/0`))).toEqual([]);
    expect(await used()).toBe(before);
  });
});
