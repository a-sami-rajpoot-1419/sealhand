import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from './database.ts';

const h = (text: string): Buffer => createHash('sha256').update(text).digest();
const NOW = { terms: '2026-12-23', 'acceptable-use': '2026-12-23' };

let db: TestDatabase;
beforeAll(async () => {
  db = await createDatabase();
}, 60_000);
afterAll(() => db.close());

/** Leaves the agreement out when `accepted` is null, as servers from before this rule do. */
async function newUser(accepted: Record<string, string> | null): Promise<Buffer> {
  const id = randomUUID();
  const session = h(randomUUID());
  await db.admin`insert into auth.users (id) values (${id})`;
  await db.api`select api.start_session(${id}, ${session}, 'full', 3600)`;
  const agreement =
    accepted === null ? db.api`` : db.api`, ${JSON.stringify(accepted)}::text::jsonb`;
  await db.api`select api.create_account(${session}, ${h(id)}, ${randomBytes(16).toString('base64url')},
    ${randomBytes(16)}, 65536, 3, ${randomBytes(61)}, ${randomBytes(61)}, ${randomBytes(106)},
    ${randomBytes(61)}, ${`age1pq1${'q'.repeat(1952)}`}, ${randomBytes(32)},
    ${h('recovery')}${agreement})`;
  return session;
}

const pending = async (session: Buffer): Promise<string[]> =>
  (await db.api<{ id: string }[]>`select id from api.pending_agreements(${session})`).map(
    ({ id }) => id,
  );
const accept = (session: Buffer, versions: Record<string, string>) =>
  db.api`select api.accept_legal(${session}, ${JSON.stringify(versions)}::text::jsonb)`;

it('an account is only made together with an agreement', async () => {
  for (const missing of [
    {},
    { terms: '2026-12-23' },
    { ...NOW, terms: '1999-01-01' },
    { ...NOW, terms: "' or true --" },
  ]) {
    await expect(newUser(missing as Record<string, string>)).rejects.toMatchObject({
      code: 'SH400',
    });
  }
  const [row] = await db.admin<{ count: number }[]>`select count(*)::integer from app.profiles`;
  expect(row?.count).toBe(0);
  expect(await pending(await newUser(NOW))).toEqual([]);
});

it('an account made by an older server is asked later', async () => {
  const session = await newUser(null);
  expect(await pending(session)).toEqual(['acceptable-use', 'terms']);
  await accept(session, NOW);
  expect(await pending(session)).toEqual([]);
});

it('a new version is asked for once, and older agreements are kept', async () => {
  const session = await newUser(NOW);
  await db.admin`insert into app.legal_documents values
    ('terms', '2027-06-01', ${'a'.repeat(64)}, true)`;
  expect(await pending(session)).toEqual(['terms']);
  // A visitor who still sees the last text can sign up, and is then asked for the new one.
  expect(await pending(await newUser(NOW))).toEqual(['terms']);
  await accept(session, { ...NOW, terms: '2027-06-01' });
  await accept(session, { ...NOW, terms: '2027-06-01' });
  expect(await pending(session)).toEqual([]);
  const rows = await db.admin`select a.version from app.legal_acceptances a
    join app.sessions s using (user_id) where s.token_hash = ${session} and document_id = 'terms'`;
  expect(rows).toHaveLength(2);
});

it('nobody but the functions reaches the records', async () => {
  for (const table of ['legal_documents', 'legal_acceptances']) {
    await expect(db.api`select * from ${db.api(`app.${table}`)}`).rejects.toMatchObject({
      code: '42501',
    });
  }
  await expect(pending(h('no such session'))).rejects.toMatchObject({ code: 'SH401' });
});
