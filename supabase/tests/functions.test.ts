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
  /** Session token text of a signed-in user. */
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
  await db.api`select api.create_share(${id}, ${owner && h(owner)}, ${h(sender)}, ${h('manage')},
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

interface User {
  id: string;
  session: string;
}

async function signIn(id: string, level = 'full'): Promise<string> {
  const session = randomUUID();
  await db.api`select api.start_session(${id}, ${h(session)}, ${level}, 3600)`;
  return session;
}

const createAccount = (session: string, email: string, sealed = randomBytes(61)) =>
  db.api`select api.create_account(${h(session)}, ${h(email)}, ${newId()}, ${randomBytes(16)},
    65536, 3, ${sealed}, ${randomBytes(61)}, ${randomBytes(106)}, ${randomBytes(61)},
    ${`age1pq1${'q'.repeat(1952)}`}, ${randomBytes(32)}, ${h(`recovery ${email}`)})`;

async function newUser(): Promise<User> {
  const id = randomUUID();
  await db.admin`insert into auth.users (id) values (${id})`;
  await createAccount(await signIn(id, 'verified'), id);
  return { id, session: await signIn(id) };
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
    const { session: owner } = await newUser();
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

  it('ends for good at the 20th wrong password in a row, and tells the sender why', async () => {
    const [guessed, lucky] = [await ready(), await ready()];
    const status = async (id: string) =>
      (await db.api`select state from api.share_status(${id}, ${h('manage')})`)[0]?.state as string;
    const miss = async (id: string) => {
      await db.admin`update app.shares set locked_until = null where id = ${id}`;
      return (await open(id, 'wrong')).status;
    };
    for (const id of [guessed, lucky]) {
      for (let i = 0; i < 19; i++) expect(await miss(id)).toBe('wrong_password');
      expect(await status(id)).toBe('ready');
    }
    expect(await miss(guessed)).toBe('gone');
    expect(await status(guessed)).toBe('guessed');
    expect((await open(guessed)).status).toBe('gone');

    // A right password in between starts the count again.
    expect((await open(lucky)).status).toBe('ok');
    expect(await miss(lucky)).toBe('wrong_password');
    expect(await status(lucky)).toBe('ready');
  });

  it('tells only its sender what became of it', async () => {
    const status = (id: string, manage = 'manage') =>
      db.api`select * from api.share_status(${id}, ${h(manage)})`;
    const id = await ready({ maxOpens: 2 });
    expect(await status(id, 'guess')).toHaveLength(0);
    expect(await status(id)).toMatchObject([{ state: 'ready', opens: 0, max_opens: 2 }]);
    await open(id);
    expect(await status(id)).toMatchObject([{ state: 'ready', opens: 1 }]);
    await open(id);
    expect(await status(id)).toMatchObject([{ state: 'consumed', opens: 2 }]);
    const [old, stopped, removed] = [await ready(), await ready(), await ready()];
    await db.admin`update app.shares set created_at = now() - interval '2 hours',
      expires_at = now() - interval '1 second' where id = ${old}`;
    await db.api`select api.revoke_share(${stopped}, ${h('manage')}, null)`;
    await db.admin`update app.shares set state = 'revoked', taken_down_at = now() where id = ${removed}`;
    expect((await status(old))[0]?.state).toBe('expired');
    expect((await status(stopped))[0]?.state).toBe('revoked');
    expect((await status(removed))[0]?.state).toBe('removed');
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
    const id = await ready({ owner: ana.session });
    const list = (user: User) =>
      db.api`select id from api.list_shares(${h(user.session)}, null, 50)`;
    const revoke = (session: string | null) =>
      db.api`select api.revoke_share(${id}, ${h('nope')}, ${session && h(session)})`;
    expect((await list(ana)).map((row): unknown => row.id)).toEqual([id]);
    expect(await list(ben)).toHaveLength(0);
    await fails(revoke(ben.session), 'SH404');
    await fails(revoke(null), 'SH404');
    await revoke(ana.session);
  });

  it('never get each other’s vault', async () => {
    const [ana, ben] = [await newUser(), await newUser()];
    const vault = async (user: User) =>
      (await db.api`select account_ref from api.get_vault(${h(user.session)})`)[0]
        ?.account_ref as string;
    expect(await vault(ana)).not.toBe(await vault(ben));
    const benCode = await signIn(ben.id, 'verified');
    const stolen = await db.api`select * from api.get_vault_for_recovery(
      ${h(benCode)}, ${h(`recovery ${ana.id}`)})`;
    expect(stolen).toHaveLength(0);
  });

  it('deleting a user revokes their files and queues the stored parts for removal', async () => {
    const user = await newUser();
    const id = await ready({ owner: user.session });
    await db.admin`delete from auth.users where id = ${user.id}`;
    expect((await open(id)).status).toBe('gone');
    const [row] = await db.admin`select owner_id, sealed_label from app.shares where id = ${id}`;
    expect(row).toEqual({ owner_id: null, sealed_label: null });
    const queued = await db.api`select id from api.expired_shares(100)`;
    expect(queued.map((share): unknown => share.id)).toContain(id);
    await fails(db.api`select * from api.get_vault(${h(user.session)})`, 'SH401');
  });
});

describe('sessions', () => {
  const salt = randomBytes(16);
  const changePassword = (session: string, recovery: string | null) =>
    db.api`select api.change_password(${h(session)}, ${recovery && h(recovery)}, ${salt}, 65536, 3,
      ${randomBytes(61)})`;

  it('with only a verified email open nothing', async () => {
    const user = await newUser();
    const code = await signIn(user.id, 'verified');
    await fails(db.api`select * from api.get_vault(${h(code)})`, 'SH401');
    await fails(db.api`select * from api.list_shares(${h(code)}, null, 10)`, 'SH401');
    await fails(create({ owner: code }), 'SH401');
    await fails(changePassword(code, null), 'SH401');
    await fails(changePassword(code, 'wrong recovery key'), 'SH403');
    await fails(
      db.api`select api.change_recovery_key(${h(code)}, ${randomBytes(61)}, ${h('x')})`,
      'SH401',
    );
  });

  it('stop working when they expire or end', async () => {
    const user = await newUser();
    const other = await signIn(user.id);
    await db.api`select api.end_session(${h(other)})`;
    await fails(db.api`select * from api.get_vault(${h(other)})`, 'SH401');
    await db.admin`update app.sessions set expires_at = now() where user_id = ${user.id}`;
    await fails(db.api`select * from api.get_vault(${h(user.session)})`, 'SH401');
  });

  it('all end when the password changes, except the one that changed it', async () => {
    const user = await newUser();
    const other = await signIn(user.id);
    await changePassword(user.session, null);
    await db.api`select * from api.get_vault(${h(user.session)})`;
    await fails(db.api`select * from api.get_vault(${h(other)})`, 'SH401');
  });

  it('recovery with the right key gives full access', async () => {
    const user = await newUser();
    const code = await signIn(user.id, 'verified');
    await changePassword(code, `recovery ${user.id}`);
    expect(await db.api`select * from api.get_vault(${h(code)})`).toHaveLength(1);
    await fails(db.api`select * from api.get_vault(${h(user.session)})`, 'SH401');
  });

  it('cannot create a second account over the first', async () => {
    const user = await newUser();
    await fails(createAccount(await signIn(user.id, 'verified'), 'someone else'), 'SH409');
  });

  it('refuse a vault of the wrong shape', async () => {
    const id = randomUUID();
    await db.admin`insert into auth.users (id) values (${id})`;
    const session = await signIn(id, 'verified');
    await fails(createAccount(session, id, randomBytes(60)), 'SH400');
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
