import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from './database.ts';

const MB = 1024 * 1024;
const PART = 5 * MB;
const h = (...parts: (string | Buffer)[]): Buffer =>
  parts.reduce((hash, part) => hash.update(part), createHash('sha256')).digest();
const newId = (): string => randomBytes(16).toString('base64url');
const START = Buffer.alloc(32);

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
}

async function newUser(): Promise<User> {
  const id = randomUUID();
  const verified = h(randomUUID());
  const session = h(randomUUID());
  await db.admin`insert into auth.users (id) values (${id})`;
  await db.api`select api.start_session(${id}, ${verified}, 'verified', 3600)`;
  await db.api`select api.create_account(${verified}, ${h(id)}, ${newId()}, ${randomBytes(16)},
    65536, 3, ${randomBytes(61)}, ${randomBytes(61)}, ${randomBytes(106)}, ${randomBytes(61)},
    ${`age1pq1${'q'.repeat(1952)}`}, ${randomBytes(32)}, ${h(`recovery ${id}`)})`;
  await db.api`select api.start_session(${id}, ${session}, 'full', 3600)`;
  return { id, session };
}

async function newInbox(user: User): Promise<string> {
  const id = newId();
  await db.api`select api.set_inbox(${user.session}, ${id})`;
  return id;
}

async function sendTo(inbox: string, size = 1000, sender: string = randomUUID()): Promise<string> {
  const id = newId();
  await db.api`select api.create_inbox_item(${id}, ${inbox}, ${h(sender)}, ${h('manage')},
    ${randomBytes(3000)}, ${size}, ${Math.ceil(size / PART)})`;
  return id;
}

async function deliver(inbox: string): Promise<string> {
  const id = await sendTo(inbox);
  await db.api`select api.record_part(${id}, ${h('manage')}, 0, 1000)`;
  await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  return id;
}

const items = async (user: User): Promise<string[]> =>
  (await db.api<{ id: string }[]>`select id from api.list_inbox(${user.session}, null, 50)`).map(
    ({ id }) => id,
  );

describe('inboxes', () => {
  it('deliver to their owner and nobody else', async () => {
    const [ana, ben] = await Promise.all([newUser(), newUser()]);
    const id = await deliver(await newInbox(ana));
    await newInbox(ben);
    expect(await items(ana)).toEqual([id]);
    expect(await items(ben)).toEqual([]);
    const open = (user: User) =>
      db.api`select api.open_inbox_item(${user.session}, ${id}, ${h(randomUUID())})`;
    await fails(open(ben), 'SH404');
    await fails(db.api`select api.remove_inbox_item(${ben.session}, ${id})`, 'SH404');
    const verified = h(randomUUID());
    await db.api`select api.start_session(${ana.id}, ${verified}, 'verified', 3600)`;
    await fails(open({ ...ana, session: verified }), 'SH401');
    await fails(db.api`select * from api.list_inbox(${verified}, null, 50)`, 'SH401');

    const grant = h('grant');
    await db.api`select api.open_inbox_item(${ana.session}, ${id}, ${grant})`;
    const [row] = await db.api`select api.use_grant(${id}, ${grant}, 0) as size`;
    expect(row?.size).toBe(1000);
    await db.api`select api.remove_inbox_item(${ana.session}, ${id})`;
    expect(await items(ana)).toEqual([]);
    await fails(db.api`select api.use_grant(${id}, ${grant}, 0)`, 'SH404');
  });

  it('cannot be opened as if they were links', async () => {
    const id = await deliver(await newInbox(await newUser()));
    for (const guess of [null, h('link'), Buffer.alloc(0)]) {
      expect(await db.api`select * from api.peek_share(${id}, ${guess})`).toHaveLength(0);
      const [row] = await db.api<{ status: string }[]>`
        select * from api.open_share(${id}, ${guess}, ${guess}, ${h(randomUUID())})`;
      expect(row?.status).toBe('not_found');
    }
  });

  it('show nothing before an upload is complete, and let the sender take it back', async () => {
    const ana = await newUser();
    const inbox = await newInbox(ana);
    await sendTo(inbox);
    expect(await items(ana)).toEqual([]);
    const id = await deliver(inbox);
    await fails(db.api`select api.revoke_share(${id}, ${h('stranger')}, null)`, 'SH404');
    await db.api`select api.revoke_share(${id}, ${h('manage')}, null)`;
    expect(await items(ana)).toEqual([]);
  });

  it('stop at the old address when the link is replaced or switched off', async () => {
    const ana = await newUser();
    const old = await newInbox(ana);
    const id = await deliver(old);
    const next = await newInbox(ana);
    await fails(sendTo(old), 'SH404');
    const [found] = await db.api`select api.find_inbox(${old}) as recipient`;
    expect(found?.recipient).toBeNull();
    expect(await items(ana)).toEqual([id]);
    await db.api`select api.remove_inbox(${ana.session})`;
    await fails(sendTo(next), 'SH404');
    expect(await items(ana)).toEqual([id]);
    const [mine] = await db.api`select api.get_inbox(${ana.session}) as id`;
    expect(mine?.id).toBeNull();
  });

  it('cannot take over an address in use', async () => {
    const [ana, ben] = await Promise.all([newUser(), newUser()]);
    const inbox = await newInbox(ana);
    await fails(db.api`select api.set_inbox(${ben.session}, ${inbox})`, 'SH409');
  });

  it('stay within the size of one file, one sender and one inbox, even in parallel', async () => {
    const inbox = await newInbox(await newUser());
    await fails(sendTo(inbox, 26 * MB), 'SH413');
    await sendTo(inbox, 25 * MB, 'one');
    await sendTo(inbox, 25 * MB, 'one');
    await fails(sendTo(inbox, 25 * MB, 'one'), 'SH429');
    const more = await Promise.allSettled(Array.from({ length: 10 }, () => sendTo(inbox, 25 * MB)));
    // 150 MB fits six, and two are there already.
    expect(more.filter(({ status }) => status === 'fulfilled')).toHaveLength(4);
    const refused = more.find((result) => result.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'SH430' });
    await db.admin`update app.shares set state = 'revoked' where size_bytes = ${25 * MB}`;
    for (const { id } of await db.api<{ id: string }[]>`select id from api.expired_shares(100)`) {
      await db.api`select api.confirm_deleted(${id})`;
    }
  });

  it('go with the account', async () => {
    const ana = await newUser();
    const id = await deliver(await newInbox(ana));
    await db.admin`delete from auth.users where id = ${ana.id}`;
    const [row] = await db.admin`select state, recipient_id from app.shares where id = ${id}`;
    expect(row).toEqual({ state: 'revoked', recipient_id: null });
    const due = await db.api<{ id: string }[]>`select id from api.expired_shares(100)`;
    expect(due.map((share) => share.id)).toContain(id);
  });
});

/** A finished file with receipts switched on, opened once. */
async function openedFile(owner: User, receiptKey: Buffer | null = randomBytes(32)) {
  const id = newId();
  const grant = h(randomUUID());
  await db.api`select api.create_share(${id}, ${owner.session}, ${h(randomUUID())}, ${h('manage')},
    ${h('link')}, ${h('access')}, null, ${randomBytes(106)}, null, 1000, 1, null, 3600,
    ${receiptKey})`;
  await db.api`select api.record_part(${id}, ${h('manage')}, 0, 1000)`;
  await db.api`select api.complete_share(${id}, ${h('manage')}, ${Buffer.from('m')})`;
  await db.api`select * from api.open_share(${id}, ${h('link')}, ${h('access')}, ${grant})`;
  return { id, grant };
}

const record = (id: string, grant: Buffer, payload = randomBytes(200)) =>
  db.api`select api.record_receipt(${id}, ${grant}, ${payload}, ${randomBytes(64)})`;

const logLength = async (): Promise<number> => {
  const [row] = await db.admin`select count(*)::int as n from app.receipt_log`;
  return Number(row?.n);
};

describe('receipts', () => {
  it('need a live opening of that same file, and count once', async () => {
    const owner = await newUser();
    const [a, b] = [await openedFile(owner), await openedFile(owner)];
    await fails(record(a.id, b.grant), 'SH404');
    await fails(record(a.id, h('made up')), 'SH404');
    const start = await logLength();
    await record(a.id, a.grant);
    await record(a.id, a.grant);
    expect(await logLength()).toBe(start + 1);
    await db.admin`update app.share_grants set expires_at = now() where token_hash = ${b.grant}`;
    await fails(record(b.id, b.grant), 'SH404');
    const quiet = await openedFile(owner, null);
    await fails(record(quiet.id, quiet.grant), 'SH404');
  });

  it('are shown only to the sender', async () => {
    const [ana, ben] = await Promise.all([newUser(), newUser()]);
    const { id, grant } = await openedFile(ana);
    await record(id, grant);
    expect(await db.api`select * from api.list_receipts(${ana.session}, ${id})`).toHaveLength(1);
    expect(await db.api`select * from api.list_receipts(${ben.session}, ${id})`).toHaveLength(0);
  });

  it('form one unbroken chain, even when added in parallel', async () => {
    const owner = await newUser();
    const opened = await Promise.all(Array.from({ length: 30 }, () => openedFile(owner)));
    await Promise.all(opened.map(({ id, grant }) => record(id, grant)));
    const log = await db.admin<{ seq: string; entry: Buffer; head: Buffer }[]>`
      select seq, entry, head from app.receipt_log order by seq`;
    let head: Buffer = START;
    log.forEach((row, i) => {
      expect(Number(row.seq)).toBe(i + 1);
      head = h(head, row.entry);
      expect(row.head).toEqual(head);
    });
    await db.api`select api.make_checkpoint()`;
    await db.api`select api.make_checkpoint()`;
    const [newest] = await db.api<{ seq: string; head: Buffer }[]>`
      select * from api.list_checkpoints(null, 1)`;
    expect(newest).toMatchObject({ seq: String(log.length), head });
    const [read] = await db.api<{ entries: Buffer }[]>`select api.read_log(0, 1000) as entries`;
    expect(read?.entries).toEqual(Buffer.concat(log.map(({ entry }) => entry)));
  });

  it('come with everything needed to reach a checkpoint', async () => {
    const owner = await newUser();
    const [first, second] = [await openedFile(owner), await openedFile(owner)];
    await record(first.id, first.grant);
    const list = async () => {
      const [row] = await db.api<
        { before: Buffer; later: Buffer | null; checkpoint_head: Buffer | null; seq: string }[]
      >`select * from api.list_receipts(${owner.session}, ${first.id})`;
      if (!row) throw new Error('no row');
      return row;
    };
    expect(await list()).toMatchObject({ checkpoint_head: null, later: null });
    await record(second.id, second.grant);
    await db.api`select api.make_checkpoint()`;
    const row = await list();
    const [entry] = await db.admin<{ entry: Buffer }[]>`
      select entry from app.receipt_log where seq = ${row.seq}`;
    if (!entry || !row.later) throw new Error('no entry');
    expect(row.later).toHaveLength(32);
    expect(h(h(row.before, entry.entry), row.later)).toEqual(row.checkpoint_head);
  });

  it('stay in the log after the file and account are gone, as hashes only', async () => {
    const owner = await newUser();
    const { id, grant } = await openedFile(owner);
    await record(id, grant);
    const before = await logLength();
    await db.admin`delete from app.shares where id = ${id}`;
    const [left] =
      await db.admin`select count(*)::int as n from app.receipts where share_id = ${id}`;
    expect(left?.n).toBe(0);
    expect(await logLength()).toBe(before);
  });

  it('cannot be edited, even by our own functions', async () => {
    for (const table of ['receipt_log', 'receipt_checkpoints']) {
      for (const right of ['update', 'delete', 'truncate']) {
        const [row] = await db.admin`
          select has_table_privilege('sealhand_definer', ${`app.${table}`}, ${right}) as allowed`;
        expect(row?.allowed, `${right} ${table}`).toBe(false);
      }
    }
  });
});

describe('confirmed payees', () => {
  it('belong to one person', async () => {
    const [ana, ben] = await Promise.all([newUser(), newUser()]);
    const id = newId();
    await db.api`select api.add_payee(${ana.session}, ${id}, ${randomBytes(200)})`;
    await db.api`select api.remove_payee(${ben.session}, ${id})`;
    expect(await db.api`select * from api.list_payees(${ana.session})`).toHaveLength(1);
    expect(await db.api`select * from api.list_payees(${ben.session})`).toHaveLength(0);
    await fails(db.api`select api.add_payee(${ben.session}, ${id}, ${randomBytes(99)})`, 'SH409');
    await fails(db.api`select * from api.list_payees(${h('nobody')})`, 'SH401');
    await db.api`select api.remove_payee(${ana.session}, ${id})`;
    expect(await db.api`select * from api.list_payees(${ana.session})`).toHaveLength(0);
  });
});
