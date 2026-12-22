import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type postgres from 'postgres';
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

interface NewShare {
  id?: string;
  owner?: string | null;
  sender?: string;
  size?: number;
  parts?: number;
  maxOpens?: number | null;
  age?: number;
}

async function create(options: NewShare = {}): Promise<string> {
  const { id = newId(), owner = null, size = 1000, maxOpens = null, age = 3600 } = options;
  const sender = options.sender ?? randomUUID();
  await db.api`select api.create_share(${id}, ${owner}, ${h(sender)}, ${h('manage')},
    ${h('link')}, ${h('access')}, null, ${randomBytes(106)}, null, ${size},
    ${options.parts ?? Math.ceil(size / PART)}, ${maxOpens}, ${age})`;
  return id;
}

async function ready(options: NewShare = {}): Promise<string> {
  const { size = 1000 } = options;
  const id = await create(options);
  for (let part = 0; part * PART < size; part++) {
    const bytes = Math.min(PART, size - part * PART);
    await db.api`select api.record_part(${id}, ${h('manage')}, ${part}, ${bytes})`;
  }
  await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  return id;
}

async function open(id: string, access = 'access', grant: string = randomUUID(), link = 'link') {
  const [row] = await db.api<{ status: string; retry_after: number; sealed_identity: unknown }[]>`
    select * from api.open_share(${id}, ${h(link)}, ${h(access)}, ${h(grant)})`;
  if (!row) throw new Error('no row');
  return row;
}

async function newUser(): Promise<string> {
  const id = randomUUID();
  await db.admin`insert into auth.users values (${id})`;
  await db.admin`insert into app.profiles (user_id) values (${id})`;
  return id;
}

async function storageUsed(): Promise<number> {
  const [row] = await db.admin`select bytes from app.usage where metric = 'storage'`;
  return Number(row?.bytes);
}

const fails = (query: PromiseLike<unknown>, code: string) =>
  expect(Promise.resolve(query)).rejects.toMatchObject({ code });

describe('the API login', () => {
  it('cannot read or change any table', async () => {
    const tables = await db.admin<{ name: string }[]>`
      select format('%I.%I', schemaname, tablename) as name from pg_tables
      where schemaname in ('app', 'auth')`;
    expect(tables.length).toBeGreaterThan(8);
    for (const { name } of tables) {
      await fails(db.api.unsafe(`select * from ${name}`), '42501');
      await fails(db.api.unsafe(`delete from ${name}`), '42501');
    }
  });

  it('cannot create objects or take on another role', async () => {
    await fails(db.api`create table api.x (i int)`, '42501');
    await fails(db.api`create schema x`, '42501');
    await fails(db.api`set role sealhand_definer`, '42501');
  });

  it('runs only functions with a pinned search_path and a restricted owner', async () => {
    const functions = await db.admin<
      { name: string; owner: string; config: string[] | null; definer: boolean }[]
    >`
      select p.proname as name, r.rolname as owner, p.proconfig as config,
             p.prosecdef as definer
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_roles r on r.oid = p.proowner
      where n.nspname = 'api'`;
    expect(functions.length).toBeGreaterThan(10);
    for (const fn of functions) {
      expect(fn, fn.name).toMatchObject({
        owner: 'sealhand_definer',
        config: ['search_path=""'],
        definer: true,
      });
    }
  });

  it('is the only login that can run them', async () => {
    const open = await db.admin`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('api', 'app') and has_function_privilege('public', p.oid, 'execute')`;
    expect(open).toHaveLength(0);
  });
});

it('forces row-level security on every table', async () => {
  const unprotected = await db.admin`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relkind = 'r'
      and not (c.relrowsecurity and c.relforcerowsecurity)`;
  expect(unprotected).toHaveLength(0);
});

describe('uploading', () => {
  it('needs every part at its exact size', async () => {
    const id = await create({ size: PART + 1 });
    const record = (part: number, size: number) =>
      db.api`select api.record_part(${id}, ${h('manage')}, ${part}, ${size})`;
    await fails(record(0, PART - 1), 'SH400');
    await fails(record(2, 1), 'SH404');
    await record(0, PART);
    const complete = db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
    await fails(complete, 'SH409');
    await record(1, 1);
    await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  });

  it('refuses a stranger, and changes after completion', async () => {
    const id = await ready();
    await fails(db.api`select api.record_part(${id}, ${h('manage')}, 0, 1000)`, 'SH404');
    await fails(db.api`select api.complete_share(${id}, ${h('x')}, ${Buffer.from('m')})`, 'SH404');
    await fails(
      db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('other')})`,
      'SH409',
    );
    // The same call again is what a retry after a lost reply looks like.
    await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  });

  it('cannot be opened before it is complete', async () => {
    expect((await open(await create())).status).toBe('not_found');
  });

  it('enforces size, lifetime and part count', async () => {
    await fails(create({ size: 26 * MB }), 'SH413');
    await fails(create({ age: 25 * 3600 }), 'SH400');
    await fails(create({ age: 10 }), 'SH400');
    await fails(create({ size: 100, parts: 2 }), 'SH400');
    const owner = await newUser();
    await create({ owner, size: 50 * MB, age: 7 * 24 * 3600 });
    await fails(create({ owner, size: 51 * MB }), 'SH413');
  });

  it('refuses a duplicate id without charging for it', async () => {
    const id = await create();
    const before = await storageUsed();
    await fails(create({ id }), 'SH409');
    expect(await storageUsed()).toBe(before);
  });
});

describe('quotas', () => {
  it('hold when one sender uploads in parallel', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => create({ sender: 'racer', size: 20 * MB })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'SH429' });
    }
  });

  it('stop new uploads when shared storage is full', async () => {
    const before = await storageUsed();
    await db.admin`update app.usage set bytes = max_bytes - 500 where metric = 'storage'`;
    try {
      await fails(create({ size: 1000 }), 'SH507');
      await create({ size: 500 });
    } finally {
      await db.admin`update app.usage set bytes = ${before + 500} where metric = 'storage'`;
    }
  });

  it('stop downloads when the monthly traffic budget is spent', async () => {
    const id = await ready();
    await open(id, 'access', 'traffic');
    const get = () => db.api`select api.use_grant(${id}, ${h('traffic')}, 0) as size`;
    expect((await get())[0]).toMatchObject({ size: 1000 });
    await db.admin`update app.usage set bytes = max_bytes where metric = 'egress'`;
    try {
      await fails(get(), 'SH507');
    } finally {
      await db.admin`delete from app.usage where metric = 'egress'`;
    }
  });
});

describe('opening', () => {
  it('lets exactly one of 50 simultaneous opens use a one-time link', async () => {
    const id = await ready({ maxOpens: 1 });
    const results = await Promise.all(Array.from({ length: 50 }, () => open(id)));
    expect(results.filter((r) => r.status === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'gone')).toHaveLength(49);
  });

  it('looks without using up the link', async () => {
    const id = await ready({ maxOpens: 1 });
    for (let i = 0; i < 3; i++) {
      const [seen] = await db.api`select * from api.peek_share(${id}, ${h('link')})`;
      expect(seen).toMatchObject({ status: 'ready', opens_left: 1, needs_password: false });
    }
    expect((await open(id)).status).toBe('ok');
  });

  it('keeps a used one-time file downloadable for its opener only', async () => {
    const id = await ready({ maxOpens: 1 });
    await open(id, 'access', 'mine');
    await db.api`select api.use_grant(${id}, ${h('mine')}, 0)`;
    await db.api`select api.use_grant(${id}, ${h('mine')}, 0)`;
    await fails(db.api`select api.use_grant(${id}, ${h('theirs')}, 0)`, 'SH404');
    const other = await ready();
    await fails(db.api`select api.use_grant(${other}, ${h('mine')}, 0)`, 'SH404');
    await db.admin`update app.share_grants set expires_at = now() where token_hash = ${h('mine')}`;
    await fails(db.api`select api.use_grant(${id}, ${h('mine')}, 0)`, 'SH404');
  });

  it('locks after five wrong passwords, even for the right one, then longer each time', async () => {
    const id = await ready();
    for (let i = 0; i < 5; i++) expect((await open(id, 'wrong')).status).toBe('wrong_password');
    expect(await open(id)).toMatchObject({ status: 'locked', sealed_identity: null });
    const unlock = () => db.admin`update app.shares set locked_until = now() where id = ${id}`;
    await unlock();
    for (let i = 0; i < 5; i++) expect((await open(id, 'wrong')).status).toBe('wrong_password');
    const locked = await open(id);
    expect(locked.retry_after).toBeGreaterThan(100);
    await unlock();
    expect((await open(id)).status).toBe('ok');
  });

  it('ignores guesses from someone without the link', async () => {
    const id = await ready();
    for (let i = 0; i < 10; i++) {
      expect((await open(id, 'wrong', 'g', 'not-the-link')).status).toBe('not_found');
    }
    expect((await open(id)).status).toBe('ok');
  });

  it('stops at expiry and on revocation', async () => {
    const [expired, revoked] = [await ready(), await ready()];
    await open(revoked, 'access', 'early');
    await db.admin`update app.shares set created_at = now() - interval '2 hours',
      expires_at = now() - interval '1 second' where id = ${expired}`;
    await db.api`select api.revoke_share(${revoked}, ${h('manage')}, null)`;
    expect((await open(expired)).status).toBe('gone');
    expect((await open(revoked)).status).toBe('gone');
    await fails(db.api`select api.use_grant(${revoked}, ${h('early')}, 0)`, 'SH404');
  });
});

describe('one user and another', () => {
  it('never see or control each other’s files', async () => {
    const [ana, ben] = [await newUser(), await newUser()];
    const id = await ready({ owner: ana });
    const list = (user: string) => db.api`select id from api.list_shares(${user}, null, 50)`;
    expect((await list(ana)).map((row): unknown => row.id)).toEqual([id]);
    expect(await list(ben)).toHaveLength(0);
    await fails(db.api`select api.revoke_share(${id}, ${h('nope')}, ${ben})`, 'SH404');
    await fails(db.api`select api.revoke_share(${id}, ${h('nope')}, null)`, 'SH404');
    await db.api`select api.revoke_share(${id}, ${h('nope')}, ${ana})`;
  });

  it('deleting a user revokes their files and queues the stored parts for removal', async () => {
    const user = await newUser();
    const id = await ready({ owner: user });
    await db.admin`delete from auth.users where id = ${user}`;
    expect((await open(id)).status).toBe('gone');
    const [row] = await db.admin`select owner_id, sealed_label from app.shares where id = ${id}`;
    expect(row).toEqual({ owner_id: null, sealed_label: null });
    const queued = await db.api`select id from api.expired_shares(100)`;
    expect(queued.map((share): unknown => share.id)).toContain(id);
  });
});

describe('cleanup', () => {
  const due = async (sql: postgres.Sql = db.api): Promise<string[]> =>
    (await sql<{ id: string }[]>`select id from api.expired_shares(100)`).map((row) => row.id);

  it('waits for live downloads, then frees the space exactly once', async () => {
    const id = await ready({ maxOpens: 1 });
    await open(id, 'access', 'slow');
    expect(await due()).not.toContain(id);
    await db.admin`update app.share_grants set expires_at = now() where token_hash = ${h('slow')}`;
    expect(await due()).toContain(id);
    const before = await storageUsed();
    await db.api`select api.confirm_deleted(${id})`;
    await db.api`select api.confirm_deleted(${id})`;
    expect(await storageUsed()).toBe(before - 1000);
    expect(await due()).not.toContain(id);
  });

  it('collects abandoned uploads and leaves live files alone', async () => {
    const [abandoned, live] = [await create(), await ready()];
    await db.admin`update app.shares set upload_deadline = now() where id = ${abandoned}`;
    const ids = await due();
    expect(ids).toContain(abandoned);
    expect(ids).not.toContain(live);
    await db.api`select api.confirm_deleted(${live})`;
    expect((await open(live)).status).toBe('ok');
  });
});

it('counts rate limits correctly under parallel load', async () => {
  const hits = await Promise.all(
    Array.from({ length: 40 }, async () => {
      const [row] = await db.api<{ wait: number }[]>`
        select api.hit_rate_limit(${h('ip')}, 'test', 10, 86400) as wait`;
      return row?.wait;
    }),
  );
  expect(hits.filter((wait) => wait === 0)).toHaveLength(10);
});
