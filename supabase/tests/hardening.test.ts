import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  encryptFile,
  generateKeyPair,
  type KeyPair,
  sealReportKey,
  TEXT_TYPE,
} from '@sealhand/crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabase, type TestDatabase } from './database.ts';

const MB = 1024 * 1024;
const PART = 5 * MB;
const h = (text: string): Buffer => createHash('sha256').update(text).digest();
const newId = (): string => randomBytes(16).toString('base64url');

let db: TestDatabase;
beforeAll(async () => {
  db = await createDatabase();
}, 60_000);
afterAll(() => db.close());

const fails = (query: PromiseLike<unknown>, code: string) =>
  expect(Promise.resolve(query)).rejects.toMatchObject({ code });

interface Sender {
  network?: string;
  session?: Buffer | null;
  size?: number;
}

const reserve = (
  id: string,
  { network = randomUUID(), session = null, size = 1000 }: Sender = {},
) =>
  db.api`select api.create_share(${id}, ${session}, ${h(network)}, ${h('manage')}, ${h(`link ${id}`)},
    ${h('access')}, null, ${randomBytes(106)}, null, ${size}, ${Math.ceil(size / PART)}, null, 3600,
    null)`;

async function send(sender: Sender = {}): Promise<string> {
  const id = newId();
  const { size = 1000 } = sender;
  await reserve(id, sender);
  for (let part = 0; part * PART < size; part++) {
    const bytes = Math.min(PART, size - part * PART);
    await db.api`select api.record_part(${id}, ${h('manage')}, ${part}, ${bytes})`;
  }
  await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  return id;
}

async function open(id: string): Promise<{ status: string; grant: Buffer }> {
  const grant = h(randomUUID());
  const [row] = await db.api<{ status: string }[]>`
    select status from api.open_share(${id}, ${h(`link ${id}`)}, ${h('access')}, ${grant})`;
  return { status: row?.status ?? '', grant };
}

async function newUser(email: string = randomUUID()): Promise<{ id: string; session: Buffer }> {
  const id = randomUUID();
  const session = h(randomUUID());
  await db.admin`insert into auth.users (id) values (${id})`;
  await db.api`select api.start_session(${id}, ${session}, 'full', 3600)`;
  await db.api`select api.create_account(${session}, ${h(email)}, ${newId()}, ${randomBytes(16)},
    65536, 3, ${randomBytes(61)}, ${randomBytes(61)}, ${randomBytes(106)}, ${randomBytes(61)},
    ${`age1pq1${'q'.repeat(1952)}`}, ${randomBytes(32)}, ${h('recovery')})`;
  return { id, session };
}

interface Report {
  link?: string;
  session?: Buffer | null;
  reporter?: string;
  details?: string | null;
}

const report = (id: string, options: Report = {}) =>
  db.api`select api.report_share(${id}, ${options.link === undefined ? h(`link ${id}`) : h(options.link)},
    ${options.session ?? null}, ${h(options.reporter ?? randomUUID())}, 'malware',
    ${options.details ?? null}, null)`;

/** What the operator's own settings hold, for the commands that need more than the database. */
let operator: Record<string, string> = {};

// Every command is a program of its own, and some tests start a dozen.
vi.setConfig({ testTimeout: 30_000 });

async function moderate(...args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL('../moderate.ts', import.meta.url)), ...args],
    { env: { ...process.env, ADMIN_DATABASE_URL: db.adminUrl, ...operator } },
  );
  return stdout;
}

const markReviewed = (ids: string[]) =>
  db.admin`update app.abuse_reports set reviewed_at = now() where share_id = any(${ids})`;

/** Marks a file as opened by the operator, without needing its stored copy. */
async function check(id: string): Promise<void> {
  await shareKey(id, Buffer.from('sealed key'));
  await markReviewed([id]);
}

const shareKey = (id: string, key: Buffer, reporter: string = randomUUID()) =>
  db.api`select api.report_share(${id}, ${h(`link ${id}`)}, null, ${h(reporter)}, 'malware', null,
    null, ${key})`;

const due = async (): Promise<string[]> =>
  (await db.api<{ id: string }[]>`select id from api.expired_shares(100)`).map(({ id }) => id);

const endBlocks = () => db.admin`update app.blocks set blocked_until = now() - interval '1 second'`;

describe('downloads', () => {
  const fetchPart = (id: string, grant: Buffer, part = 0, reader = randomUUID()) =>
    db.api`select api.use_grant(${id}, ${grant}, ${part}, ${h(reader)})`;

  it('allow each opening enough for a bad connection, but not endless copies', async () => {
    const id = await send({ size: PART + 10 });
    const { grant } = await open(id);
    let served = 0;
    let error: unknown;
    while (!error && served < 100) {
      await fetchPart(id, grant, 0).then(
        () => served++,
        (cause: unknown) => (error = cause),
      );
    }
    expect(error).toMatchObject({ code: 'SH420' });
    // 20 MB and five times the file, in parts of 5 MB.
    expect(served).toBe(9);
    // Another opening has its own allowance.
    await fetchPart(id, (await open(id)).grant, 0);
  });

  it('stop one network from using up the month for everyone', async () => {
    const id = await send({ size: 25 * MB });
    const network = randomUUID();
    const results: string[] = [];
    for (let opening = 0; opening < 21; opening++) {
      const { grant } = await open(id);
      for (let part = 0; part < 5; part++) {
        results.push(
          await fetchPart(id, grant, part, network).then(
            () => 'ok',
            (error: unknown) => (error as { code: string }).code,
          ),
        );
      }
    }
    expect(results.filter((result) => result === 'ok')).toHaveLength(100);
    expect(results.at(-1)).toBe('SH420');
    await fetchPart(id, (await open(id)).grant, 0);
  });
});

it('keeps room for accounts when sends without one fill their part of the storage', async () => {
  const ids: string[] = [];
  let error: unknown;
  while (!error && ids.length < 30) {
    const id = newId();
    await reserve(id, { size: 25 * MB }).then(
      () => ids.push(id),
      (cause: unknown) => (error = cause),
    );
  }
  expect(error).toMatchObject({ code: 'SH507' });
  expect(ids.length * 25).toBeLessThanOrEqual(600);
  await reserve(newId(), { size: 25 * MB, session: (await newUser()).session });
  await db.admin`update app.shares set state = 'revoked' where id = any(${ids})`;
  for (const id of ids) await db.api`select api.confirm_deleted(${id})`;
});

describe('reports', () => {
  it('need the link or the inbox, and count once per reporter', async () => {
    const id = await send();
    await fails(report(id, { link: 'guess' }), 'SH404');
    await fails(report(newId()), 'SH404');
    await fails(report(id, { link: 'guess', session: (await newUser()).session }), 'SH404');
    await fails(report(id, { details: 'x'.repeat(2001) }), 'SH400');
    await report(id, { reporter: 'ana' });
    await report(id, { reporter: 'ana' });
    await report(id, { reporter: 'ben' });
    const rows = await db.admin`select 1 from app.abuse_reports where share_id = ${id}`;
    expect(rows).toHaveLength(2);
  });

  it('cannot be read or decided by the Worker', async () => {
    await fails(db.api`select * from app.abuse_reports`, '42501');
    await fails(db.api`select app.take_down(${newId()})`, '42501');
    await fails(db.api`select app.dismiss_reports(${newId()})`, '42501');
  });
});

describe('the moderation command', () => {
  it('lists reports without letting them control the terminal', async () => {
    const id = await send();
    await report(id, { details: 'bad\u001b[2J\u202efile' });
    const text = await moderate('reports');
    expect(text).toContain(id);
    expect(text).toContain('bad?[2J?file');
    expect(await moderate('dismiss', id)).toContain('Closed 1');
    expect(await moderate('reports')).not.toContain(id);
    expect((await open(id)).status).toBe('ok');
  });

  it('takes a file down at once, but blocks nobody before someone has opened it', async () => {
    const network = randomUUID();
    const id = await send({ network });
    const { grant } = await open(id);
    await report(id);
    await expect(moderate('block', id)).rejects.toThrow('take it down first');
    await moderate('takedown', `https://sealhand.example/s/${id}#secret`);
    expect((await open(id)).status).toBe('gone');
    await fails(db.api`select api.use_grant(${id}, ${grant}, 0, ${h('reader')})`, 'SH404');
    await expect(moderate('block', id)).rejects.toThrow('open the file');
    await reserve(newId(), { network });
  });

  it('blocks a sender for longer each time, and once per file', async () => {
    const network = randomUUID();
    const days: number[] = [];
    for (let strike = 0; strike < 3; strike++) {
      const id = await send({ network });
      await check(id);
      await moderate('takedown', id);
      await moderate('block', id);
      await moderate('block', id);
      await fails(reserve(newId(), { network }), 'SH451');
      const [row] = await db.admin<{ days: number }[]>`
        select round(extract(epoch from blocked_until - now()) / 86400)::integer as days
        from app.blocks where subject = ${h(network)}`;
      days.push(row?.days ?? 0);
      await endBlocks();
    }
    expect(days).toEqual([7, 30, 30]);
    await reserve(newId(), { network });
  });

  it('keeps blocking someone who deletes their account and starts again', async () => {
    const first = await newUser('mallory');
    const id = await send({ session: first.session });
    await check(id);
    await moderate('takedown', id);
    await moderate('block', id);
    const [listed] = await db.api`select state from api.list_shares(${first.session}, null, 10)`;
    expect(listed?.state).toBe('removed');
    await db.admin`delete from auth.users where id = ${first.id}`;
    const second = await newUser('mallory');
    await fails(reserve(newId(), { session: second.session }), 'SH451');
    await reserve(newId(), { session: (await newUser()).session });

    const subject = h('mallory').toString('hex');
    const blocks = await moderate('blocks');
    expect(blocks).toContain(subject);
    expect(blocks).toContain(`file ${id}`);
    expect(await moderate('unblock', subject)).toContain('Unblocked');
    await reserve(newId(), { session: second.session });
  });

  it('lifts every block that one file led to, for someone who objects', async () => {
    const { session } = await newUser();
    const network = randomUUID();
    const id = await send({ session, network });
    await check(id);
    await moderate('takedown', id);
    await moderate('block', id);
    await fails(reserve(newId(), { session }), 'SH451');
    await fails(reserve(newId(), { network }), 'SH451');
    expect(await moderate('unblock', id)).toContain('Unblocked');
    expect(await moderate('unblock', id)).toContain('not blocked');
    await reserve(newId(), { session });
    await reserve(newId(), { network });
  });

  it('blocks an account for a year from the third time', async () => {
    const { session } = await newUser('repeat');
    const days: number[] = [];
    for (let strike = 0; strike < 3; strike++) {
      const id = await send({ session });
      await check(id);
      await moderate('takedown', id);
      await moderate('block', id);
      const [row] = await db.admin<{ days: number }[]>`
        select round(extract(epoch from blocked_until - now()) / 86400)::integer as days
        from app.blocks where subject = ${h('repeat')}`;
      days.push(row?.days ?? 0);
      await endBlocks();
    }
    expect(days.slice(0, 2)).toEqual([7, 30]);
    expect(days[2]).toBeGreaterThanOrEqual(365);
  });

  it('refuses anything that is not a file id', async () => {
    await expect(moderate('takedown', "' or true --")).rejects.toThrow('22-character');
    await expect(moderate('takedown', newId())).rejects.toThrow('no such share');
  });
});

describe('a reported file whose key was shared', () => {
  const consume = async (id: string) => {
    await db.admin`update app.shares set state = 'consumed' where id = ${id}`;
  };

  it('is kept until someone has checked it, even when its sender stops it', async () => {
    const id = await send();
    await shareKey(id, randomBytes(100));
    await consume(id);
    expect(await due()).not.toContain(id);
    await db.api`select api.revoke_share(${id}, ${h('manage')}, null)`;
    expect((await open(id)).status).toBe('gone');
    expect(await due()).not.toContain(id);
    await markReviewed([id]);
    expect(await due()).toContain(id);
  });

  it('is not kept after a dismissal, after 7 days, or without a key', async () => {
    const [dismissed, old, plain] = [await send(), await send(), await send()];
    await shareKey(dismissed, randomBytes(100));
    await shareKey(old, randomBytes(100));
    await report(plain);
    for (const id of [dismissed, old, plain]) await consume(id);
    await moderate('dismiss', dismissed);
    await db.admin`update app.abuse_reports set held_until = now() where share_id = ${old}`;
    expect(await due()).toEqual(expect.arrayContaining([dismissed, old, plain]));
    await db.api`select api.prune()`;
    const rows = await db.admin`
      select 1 from app.abuse_reports where share_id in (${dismissed}, ${old}) and sealed_key is not null`;
    expect(rows).toHaveLength(0);
  });

  it('can get its key in a second report, but nobody can replace a key', async () => {
    const id = await send();
    const [first, second] = [randomBytes(100), randomBytes(100)];
    await report(id, { reporter: 'cleo' });
    await shareKey(id, first, 'cleo');
    await shareKey(id, second, 'cleo');
    const rows = await db.admin<{ sealed_key: Buffer }[]>`
      select sealed_key from app.abuse_reports where share_id = ${id}`;
    expect(rows.map((row) => row.sealed_key.equals(first))).toEqual([true]);
  });

  it('cannot fill the storage together with others', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await send({ size: 24 * MB });
      await shareKey(id, randomBytes(100));
      ids.push(id);
    }
    const rows = await db.admin`
      select 1 from app.abuse_reports where share_id = any(${ids}) and held_until is not null`;
    expect(rows).toHaveLength(4);
    await markReviewed(ids);
    await db.admin`update app.shares set state = 'revoked' where id = any(${ids})`;
    for (const id of ids) await db.api`select api.confirm_deleted(${id})`;
  });

  it('is opened by the operator, and only with a key that fits', async () => {
    const reviewer = await generateKeyPair();
    const owner: KeyPair = await generateKeyPair();
    const text = 'Pay here\u001b[2J now';
    const info = { name: 'bad\u202ename.txt', type: TEXT_TYPE };
    const sealed = await encryptFile(new Blob([text]).stream(), info, owner.recipient);
    const body = Buffer.from(await new Response(sealed.stream).arrayBuffer());

    const asked: string[] = [];
    const storage = createServer((request, response) => {
      asked.push(`${request.url ?? ''} ${String(request.headers.apikey)}`);
      response.end(body);
    });
    await new Promise<void>((resolve) => storage.listen(0, '127.0.0.1', resolve));
    const folder = await mkdtemp(join(tmpdir(), 'review-'));
    operator = {
      REVIEW_FOLDER: folder,
      REPORT_KEY: reviewer.identity,
      SUPABASE_URL: `http://127.0.0.1:${(storage.address() as AddressInfo).port}`,
      SUPABASE_SECRET_KEY: 'test-key',
    };
    try {
      const id = await send({ size: body.length });
      await db.admin`update app.shares set sealed_metadata = ${Buffer.from(await sealed.metadata)}
        where id = ${id}`;
      const wrong = await sealReportKey(id, (await generateKeyPair()).identity, reviewer.recipient);
      const moved = await sealReportKey(newId(), owner.identity, reviewer.recipient);
      await shareKey(id, Buffer.from(wrong));
      await shareKey(id, Buffer.from(moved));
      expect(await moderate('reports')).toContain('shared, so "open" works');
      await expect(moderate('open', id)).rejects.toThrow('No shared key opens this file');
      expect(asked).toEqual([]);

      const right = await sealReportKey(id, owner.identity, reviewer.recipient);
      await shareKey(id, Buffer.from(right));
      const shown = await moderate('open', id);
      expect(shown).toContain('bad?name.txt');
      expect(shown).toContain('Pay here?[2J now');
      expect(asked).toEqual([`/storage/v1/object/authenticated/ciphertext/${id}/0 test-key`]);
      const path = join(folder, `${id}.suspect`);
      expect(await readFile(path, 'utf8')).toBe(text);
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      await moderate('takedown', id);
      expect(await moderate('block', id)).toContain('They can object');
    } finally {
      operator = {};
      storage.close();
      await rm(folder, { recursive: true });
    }
  });
});

it('says whether a part that arrives late still belongs to a file', async () => {
  const kept = async (id: string) =>
    (await db.api<{ kept: boolean }[]>`select api.keeps_parts(${id}) as kept`)[0]?.kept;
  const id = await send();
  expect(await kept(id)).toBe(true);
  await db.api`select api.revoke_share(${id}, ${h('manage')}, null)`;
  expect(await kept(id)).toBe(false);
  expect(await kept(newId())).toBe(false);
});

it('forgets addresses that never became accounts, and nobody else', async () => {
  const user = await newUser();
  const [stale, recent, busy] = [randomUUID(), randomUUID(), randomUUID()];
  await db.admin`insert into auth.users (id) values (${stale}), (${recent}), (${busy})`;
  await db.admin`
    update auth.users set created_at = now() - interval '3 days', updated_at = now() - interval '2 days'
    where id in (${stale}, ${busy}, ${user.id})`;
  await db.api`select api.start_session(${busy}, ${h('busy')}, 'verified', 3600)`;
  await db.api`select upkeep.forget_unfinished_sign_ups()`;
  const rows = await db.admin<{ id: string }[]>`
    select id from auth.users where id in (${stale}, ${recent}, ${busy}, ${user.id})`;
  expect(rows.map((row) => row.id).sort()).toEqual([recent, busy, user.id].sort());
});

it('deletes reports and old blocks after their time', async () => {
  const id = await send();
  await report(id);
  await db.admin`update app.abuse_reports set created_at = now() - interval '181 days' where share_id = ${id}`;
  await db.admin`insert into app.blocks values (${h('old')}, 1, now() - interval '91 days')`;
  await db.api`select api.prune()`;
  expect(await db.admin`select 1 from app.abuse_reports where share_id = ${id}`).toHaveLength(0);
  expect(await db.admin`select 1 from app.blocks where subject = ${h('old')}`).toHaveLength(0);
});
