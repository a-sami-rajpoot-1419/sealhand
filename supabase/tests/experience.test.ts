import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from './database.ts';

const h = (text: string): Buffer => createHash('sha256').update(text).digest();
const newId = (): string => randomBytes(16).toString('base64url');

let db: TestDatabase;
beforeAll(async () => {
  db = await createDatabase();
}, 60_000);
afterAll(() => db.close());

const fails = (query: PromiseLike<unknown>, code: string) =>
  expect(Promise.resolve(query)).rejects.toMatchObject({ code });

interface User {
  id: string;
  session: Buffer;
  email: string;
}

async function newUser(email: string = randomUUID()): Promise<User> {
  const id = randomUUID();
  const session = h(randomUUID());
  await db.admin`insert into auth.users (id) values (${id})`;
  await db.api`select api.start_session(${id}, ${session}, 'full', 36000)`;
  await db.api`select api.create_account(${session}, ${h(email)}, ${newId()}, ${randomBytes(16)},
    65536, 3, ${randomBytes(61)}, ${randomBytes(61)}, ${randomBytes(106)}, ${randomBytes(61)},
    ${`age1pq1${'q'.repeat(1952)}`}, ${randomBytes(32)}, ${h('recovery')})`;
  return { id, session, email };
}

async function finish(id: string): Promise<string> {
  await db.api`select api.record_part(${id}, ${h('manage')}, 0, 1000)`;
  await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  return id;
}

async function send(
  session: Buffer | null = null,
  network: string = randomUUID(),
): Promise<string> {
  const id = newId();
  await db.api`select api.create_share(${id}, ${session}, ${h(network)}, ${h('manage')},
    ${h(`link ${id}`)}, ${h('access')}, null, ${randomBytes(106)}, null, 1000, 1, 1, 3600, null)`;
  return finish(id);
}

const open = (id: string) =>
  db.api`select status from api.open_share(${id}, ${h(`link ${id}`)}, ${h('access')},
    ${h(randomUUID())})`;

describe('a session', () => {
  const ask = (session: Buffer) => db.api`select api.get_vault(${session})`;
  const idleFor = (session: Buffer, time: string) =>
    db.admin`update app.sessions set last_active_at = now() - ${time}::interval
      where token_hash = ${session}`;

  it('ends after 17 minutes that nobody used, whatever its page keeps asking', async () => {
    const { session } = await newUser();
    await idleFor(session, '16 minutes 50 seconds');
    await ask(session);
    await idleFor(session, '17 minutes 1 second');
    await fails(ask(session), 'SH401');
    await fails(db.api`select api.touch_session(${session})`, 'SH401');
    await db.api`select api.prune()`;
    const [row] = await db.admin`select 1 from app.sessions where token_hash = ${session}`;
    expect(row).toBeUndefined();
  });

  it('goes on when its owner is active', async () => {
    const { session } = await newUser();
    await idleFor(session, '16 minutes');
    await db.api`select api.touch_session(${session})`;
    const [row] = await db.admin<{ fresh: boolean }[]>`
      select last_active_at > now() - interval '5 seconds' as fresh from app.sessions
      where token_hash = ${session}`;
    expect(row?.fresh).toBe(true);
  });
});

describe('a new email address', () => {
  it('moves the account, ends other sessions and can be undone', async () => {
    const user = await newUser();
    const other = h(randomUUID());
    await db.api`select api.start_session(${user.id}, ${other}, 'full', 3600)`;
    const change = (hash: Buffer) =>
      db.api<{ old: Buffer }[]>`select api.change_email(${user.session}, ${hash}) as old`;
    const next = h(randomUUID());
    expect((await change(next))[0]?.old).toEqual(h(user.email));
    await fails(db.api`select api.get_vault(${other})`, 'SH401');
    expect(await db.api`select * from api.sign_in_settings(${next})`).toHaveLength(1);
    expect(await db.api`select * from api.sign_in_settings(${h(user.email)})`).toHaveLength(0);
    await change(h(user.email));
    expect(await db.api`select * from api.sign_in_settings(${h(user.email)})`).toHaveLength(1);
  });

  it('cannot be one that another account has, and does not shake off a block', async () => {
    const [ana, ben] = [await newUser(), await newUser()];
    await fails(db.api`select api.change_email(${ana.session}, ${h(ben.email)})`, 'SH409');
    await db.admin`insert into app.blocks (subject, strikes, blocked_until)
      values (${h(ana.email)}, 2, now() + interval '1 day')`;
    await db.api`select api.change_email(${ana.session}, ${h('elsewhere')})`;
    await fails(send(ana.session), 'SH451');
  });
});

it('a backup code works once, for its owner, even when used twice at the same moment', async () => {
  const [ana, ben] = [await newUser(), await newUser()];
  const codes = [h('one'), h('two')];
  await db.api`select api.set_backup_codes(${ana.id}, ${Buffer.concat(codes)})`;
  const use = async (user: User, code: Buffer) =>
    (await db.api<{ ok: boolean }[]>`select api.use_backup_code(${user.id}, ${code}) as ok`)[0]?.ok;
  expect(await use(ben, h('one'))).toBe(false);
  const both = await Promise.all([use(ana, h('one')), use(ana, h('one'))]);
  expect(both.sort()).toEqual([false, true]);
  const left = async () =>
    (await db.api<{ n: number }[]>`select api.backup_codes_left(${ana.id}) as n`)[0]?.n;
  expect(await left()).toBe(1);
  await db.api`select api.set_backup_codes(${ana.id}, ${Buffer.alloc(0)})`;
  expect(await left()).toBe(0);
});

it('the overview counts only what belongs to its owner', async () => {
  const [ana, ben] = [await newUser(), await newUser()];
  const read = async (user: User) =>
    (await db.api`select * from api.get_overview(${user.session})`)[0];
  await send(ana.session);
  await open(await send(ana.session));
  expect(await read(ana)).toMatchObject({
    active_links: 1,
    opened_this_week: 1,
    inbox_waiting: 0,
    used_bytes: '2000',
    has_inbox: false,
  });
  expect(await read(ben)).toMatchObject({ active_links: 0, opened_this_week: 0, used_bytes: '0' });
});

describe('the history of an inbox', () => {
  interface Item {
    id: string;
    state: string;
    opens: number;
  }
  const list = (user: User) =>
    db.api<Item[]>`select id, state, opens from api.list_received(${user.session}, null, 50)`;

  async function withInbox(): Promise<{ user: User; deliver: () => Promise<string> }> {
    const user = await newUser();
    const inbox = newId();
    await db.api`select api.set_inbox(${user.session}, ${inbox})`;
    const deliver = async (): Promise<string> => {
      const id = newId();
      await db.api`select api.create_inbox_item(${id}, ${inbox}, ${h(randomUUID())}, ${h('manage')},
        ${randomBytes(200)}, 1000, 1)`;
      return finish(id);
    };
    return { user, deliver };
  }
  const freeStorage = (id: string) => db.api`select api.confirm_deleted(${id})`;
  const age = (id: string, time: string) =>
    db.admin`update app.shares set created_at = now() - ${time}::interval - interval '1 minute',
      expires_at = now() - ${time}::interval, blobs_deleted_at = now() - ${time}::interval
      where id = ${id}`;

  it('keeps a line for each file after the file is gone, for 180 days', async () => {
    const { user, deliver } = await withInbox();
    const [opened, deleted, old] = [await deliver(), await deliver(), await deliver()];
    await db.api`select api.open_inbox_item(${user.session}, ${opened}, ${h(randomUUID())})`;
    await db.api`select api.remove_inbox_item(${user.session}, ${deleted})`;
    await freeStorage(deleted);
    await age(deleted, '30 days');
    await age(old, '181 days');
    await db.api`select api.prune()`;
    expect((await list(user)).sort((a, b) => a.state.localeCompare(b.state))).toEqual([
      { id: deleted, state: 'deleted', opens: 0 },
      { id: opened, state: 'ready', opens: 1 },
    ]);
    const [row] = await db.admin<{ blank: boolean }[]>`
      select sender_hash = ${Buffer.alloc(32)} as blank from app.shares where id = ${deleted}`;
    expect(row?.blank).toBe(true);
    expect(await db.admin`select 1 from app.shares where id = ${old}`).toHaveLength(0);
  });

  it('forgets what a sender took back unopened, and shows when it was opened first', async () => {
    const { user, deliver } = await withInbox();
    const [unopened, opened] = [await deliver(), await deliver()];
    await db.api`select api.open_inbox_item(${user.session}, ${opened}, ${h(randomUUID())})`;
    for (const id of [unopened, opened]) {
      await db.api`select api.revoke_share(${id}, ${h('manage')}, null)`;
    }
    expect(await list(user)).toEqual([{ id: opened, state: 'taken_back', opens: 1 }]);
  });

  it('drops a line only when its owner asks, and only once it has ended', async () => {
    const { user, deliver } = await withInbox();
    const stranger = await newUser();
    const id = await deliver();
    const forget = (who: User) => db.api`select api.forget_inbox_item(${who.session}, ${id})`;
    await fails(forget(user), 'SH404');
    await db.api`select api.remove_inbox_item(${user.session}, ${id})`;
    await fails(forget(stranger), 'SH404');
    await forget(user);
    expect(await list(user)).toEqual([]);
  });
});

it('notes about sent files belong to one person and stop at 500', async () => {
  const [ana, ben] = [await newUser(), await newUser()];
  const id = newId();
  const add = (user: User, note: string) =>
    db.api`select api.add_sent_note(${user.session}, ${note}, ${randomBytes(40)})`;
  await add(ana, id);
  const list = (user: User) =>
    db.api<{ id: string }[]>`select id from api.list_sent_notes(${user.session}, null, 100)`;
  expect(await list(ben)).toHaveLength(0);
  await db.api`select api.remove_sent_note(${ben.session}, ${id})`;
  expect(await list(ana)).toHaveLength(1);
  await db.admin`insert into app.sent_notes (id, user_id, sealed, created_at)
    select substr(md5(i::text), 1, 22), ${ana.id}, ${randomBytes(40)}, now() - interval '1 hour'
    from generate_series(1, 510) i`;
  await add(ana, newId());
  const [row] = await db.admin<{ n: string }[]>`
    select count(*) as n from app.sent_notes where user_id = ${ana.id}`;
  expect(Number(row?.n)).toBe(500);
});

describe('a review link', () => {
  async function reported(withKey = true): Promise<{ id: string; token: Buffer }> {
    const id = await send();
    await open(id);
    const key = withKey ? Buffer.from('sealed key') : null;
    await db.api`select api.file_report(${id}, ${h(`link ${id}`)}, null, ${h(randomUUID())},
      'malware', 'bad', null, ${key})`;
    const token = h(randomUUID());
    await db.api`select * from api.add_review_link(${id}, ${token})`;
    return { id, token };
  }
  async function start(token: Buffer): Promise<Buffer> {
    const session = h(randomUUID());
    await db.api`select api.start_review(${token}, ${session})`;
    return session;
  }
  const decide = (session: Buffer, action: string) =>
    db.api`select api.decide_review(${session}, ${action})`;
  const part = (session: Buffer) => db.api`select * from api.review_part(${session}, 0)`;
  const stateOf = async (id: string) =>
    (
      await db.admin<{ taken: boolean; blocked: boolean }[]>`
      select taken_down_at is not null as taken, sender_blocked_at is not null as blocked
      from app.shares where id = ${id}`
    )[0];

  it('starts one review, even when it is opened twice at the same moment', async () => {
    const { token } = await reported();
    const tries = await Promise.allSettled([start(token), start(token)]);
    expect(tries.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    await fails(start(token), 'SH410');
    await fails(start(h('made up')), 'SH410');
  });

  it('hands out a file whose link is used up, until it was opened, then never again', async () => {
    const { id, token } = await reported();
    const session = await start(token);
    await fails(db.api`select api.finish_reading(${session})`, 'SH409');
    expect(await part(session)).toEqual([{ share_id: id, size_bytes: 1000 }]);
    await db.api`select api.finish_reading(${session})`;
    await fails(part(session), 'SH410');
  });

  it('hands out nothing half an hour after the first part, or without a key', async () => {
    const session = await start((await reported()).token);
    await part(session);
    await db.admin`update app.review_links set fetch_until = now() where session_hash = ${session}`;
    await fails(part(session), 'SH410');
    await fails(part(await start((await reported(false)).token)), 'SH410');
  });

  it('blocks a sender only after the file was opened', async () => {
    const { id, token } = await reported();
    const session = await start(token);
    await fails(decide(session, 'remove_and_block'), 'SH409');
    expect(await stateOf(id)).toEqual({ taken: false, blocked: false });
    await part(session);
    await db.api`select api.finish_reading(${session})`;
    await decide(session, 'remove_and_block');
    expect(await stateOf(id)).toEqual({ taken: true, blocked: true });
  });

  it('is over once decided, and so is every other link to that file', async () => {
    const { id, token } = await reported();
    const second = h(randomUUID());
    await db.api`select * from api.add_review_link(${id}, ${second})`;
    const session = await start(token);
    await decide(session, 'dismiss');
    await fails(decide(session, 'remove'), 'SH401');
    await fails(start(second), 'SH410');
    expect(await stateOf(id)).toEqual({ taken: false, blocked: false });
  });

  it('gives no way to another file, and ends after an hour', async () => {
    const session = await start((await reported()).token);
    await fails(db.api`select * from api.get_review(${h('other')})`, 'SH401');
    await fails(decide(session, 'unblock everyone'), 'SH400');
    await db.admin`update app.review_links set session_until = now() where session_hash = ${session}`;
    await fails(decide(session, 'remove'), 'SH401');
  });

  it('can be replaced once after it was used, and not before', async () => {
    const { id, token } = await reported();
    const renew = async (hash: Buffer) =>
      (await db.api<{ share: string | null }[]>`select api.renew_review(${hash}) as share`)[0]
        ?.share;
    expect(await renew(token)).toBeNull();
    await start(token);
    expect(await renew(token)).toBe(id);
    expect(await renew(token)).toBeNull();
    expect(await renew(h('made up'))).toBeNull();
  });
});

it('says whether a report is news, so that nobody is emailed about a repeated one', async () => {
  const id = await send();
  const reporter = h(randomUUID());
  const file = async (key: Buffer | null) =>
    (
      await db.api<{ news: boolean }[]>`
        select api.file_report(${id}, ${h(`link ${id}`)}, null, ${reporter}, 'fraud', null, null,
          ${key}) as news`
    )[0]?.news;
  expect(await file(null)).toBe(true);
  expect(await file(null)).toBe(false);
  expect(await file(Buffer.from('key'))).toBe(true);
});
