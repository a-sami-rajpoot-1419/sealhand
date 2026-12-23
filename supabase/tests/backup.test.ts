import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from './database.ts';

const run = promisify(execFile);
const age = process.env.AGE_BIN ?? '';
const h = (text: string): Buffer => createHash('sha256').update(text).digest();
const script = (name: string): string =>
  new URL(`../../scripts/${name}.sh`, import.meta.url).pathname;

describe.skipIf(!age)('backup (needs AGE_BIN)', () => {
  let from: TestDatabase;
  let folder: string;
  let key: string;
  let backup: string;
  const session = h('session');

  const restore = (into: TestDatabase, file: string) =>
    run(script('restore'), [key, file], {
      env: { ...process.env, ADMIN_DATABASE_URL: into.adminUrl },
    });

  beforeAll(async () => {
    from = await createDatabase();
    folder = await mkdtemp(join(tmpdir(), 'sealhand-backup-'));
    key = join(folder, 'key.txt');
    backup = join(folder, 'backup.age');
    await run(age.replace(/age$/, 'age-keygen'), ['-o', key]);
    const recipient = /public key: (\S+)/.exec(await readFile(key, 'utf8'))?.[1] ?? '';

    const id = randomUUID();
    await from.admin`insert into auth.users (id) values (${id})`;
    await from.api`select api.start_session(${id}, ${session}, 'full', 3600)`;
    const accepted = JSON.stringify({ terms: '2026-12-23', 'acceptable-use': '2026-12-23' });
    await from.api`select api.create_account(${session}, ${h(id)}, ${randomBytes(16).toString('base64url')},
      ${randomBytes(16)}, 65536, 3, ${randomBytes(61)}, ${randomBytes(61)}, ${randomBytes(106)},
      ${randomBytes(61)}, ${`age1pq1${'q'.repeat(1952)}`}, ${randomBytes(32)},
      ${h('recovery')}, ${accepted}::text::jsonb)`;
    await from.api`select api.add_payee(${session}, ${randomBytes(16).toString('base64url')}, ${randomBytes(200)})`;
    await run(script('backup'), [recipient, backup], {
      env: { ...process.env, ADMIN_DATABASE_URL: from.adminUrl },
    });
  }, 120_000);
  afterAll(async () => {
    await rm(folder, { recursive: true });
    await from.close();
  });

  it('brings back every row, except sessions', async () => {
    const to = await createDatabase();
    try {
      await restore(to, backup);
      const tables = await from.admin<{ name: string }[]>`
        select format('%I.%I', schemaname, tablename) as name from pg_tables
        where schemaname in ('app', 'auth')`;
      expect(tables.length).toBeGreaterThan(15);
      const rows = async (db: TestDatabase, name: string): Promise<string[]> =>
        (
          await db.admin.unsafe<{ row: string }[]>(
            `select t::text as row from ${name} t order by 1`,
          )
        ).map(({ row }) => row);
      for (const { name } of tables) {
        const expected = name === 'app.sessions' ? [] : await rows(from, name);
        if (name !== 'app.rate_limits') expect(await rows(to, name), name).toEqual(expected);
      }
      expect(await rows(to, 'app.vault_keys')).toHaveLength(1);
      expect(await rows(to, 'app.payees')).toHaveLength(1);
      await expect(restore(to, backup), 'a second restore').rejects.toThrow(/already has accounts/);
    } finally {
      await to.close();
    }
  }, 60_000);

  it('saves nothing from a damaged or shortened backup', async () => {
    const bytes = await readFile(backup);
    const changed = Buffer.from(bytes);
    changed[changed.length - 40] = (changed.at(-40) ?? 0) ^ 1;
    const to = await createDatabase();
    try {
      for (const bad of [changed, bytes.subarray(0, -30)]) {
        const file = join(folder, 'bad.age');
        await writeFile(file, bad);
        await expect(restore(to, file)).rejects.toThrow();
      }
      const [row] = await to.admin<{ plans: number; people: number }[]>`
        select (select count(*)::integer from app.plans) as plans,
          (select count(*)::integer from auth.users) as people`;
      expect(row?.people).toBe(0);
      expect(row?.plans, 'the new database is as it was').toBeGreaterThan(0);
    } finally {
      await to.close();
    }
  }, 60_000);

  it('cannot be read without the key', async () => {
    expect((await readFile(backup)).includes('COPY app')).toBe(false);
    await expect(
      run(script('backup'), ['not-a-key', join(folder, 'x.age')], {
        env: { ...process.env, ADMIN_DATABASE_URL: from.adminUrl },
      }),
    ).rejects.toThrow();
    await expect(readFile(join(folder, 'x.age')), 'no half-made backup').rejects.toThrow();
  }, 60_000);
});
