import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

async function moderate(...args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL('../moderate.ts', import.meta.url)), ...args],
    { env: { ...process.env, ADMIN_DATABASE_URL: db.adminUrl } },
  );
  return stdout;
}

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

  it('takes a file down at once and blocks its sender for longer each time', async () => {
    const network = randomUUID();
    const days: number[] = [];
    for (let strike = 0; strike < 3; strike++) {
      const id = await send({ network });
      const { grant } = await open(id);
      await report(id);
      await moderate('takedown', `https://sealhand.example/s/${id}#secret`);
      await moderate('takedown', id);
      expect((await open(id)).status).toBe('gone');
      await fails(db.api`select api.use_grant(${id}, ${grant}, 0, ${h('reader')})`, 'SH404');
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
    await moderate('takedown', id);
    const [listed] = await db.api`select state from api.list_shares(${first.session}, null, 10)`;
    expect(listed?.state).toBe('removed');
    await db.admin`delete from auth.users where id = ${first.id}`;
    const second = await newUser('mallory');
    await fails(reserve(newId(), { session: second.session }), 'SH451');
    await reserve(newId(), { session: (await newUser()).session });

    const subject = h('mallory').toString('hex');
    expect(await moderate('blocks')).toContain(subject);
    expect(await moderate('unblock', subject)).toContain('Unblocked');
    await reserve(newId(), { session: second.session });
  });

  it('blocks an account for a year from the third time', async () => {
    const { session } = await newUser('repeat');
    const days: number[] = [];
    for (let strike = 0; strike < 3; strike++) {
      await moderate('takedown', await send({ session }));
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
