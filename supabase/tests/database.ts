import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';

export interface TestDatabase {
  /** Bypasses row-level security, for arranging and inspecting state. */
  readonly admin: postgres.Sql;
  /** The restricted login the Worker uses. */
  readonly api: postgres.Sql;
  readonly apiUrl: string;
  readonly adminUrl: string;
  /** Ends these connections but keeps the database, for tests that connect by address. */
  readonly disconnect: () => Promise<void>;
  readonly close: () => Promise<void>;
}

const migrations = new URL('../migrations/', import.meta.url);

/**
 * Creates an empty database shaped like Supabase and applies every migration to it. As on
 * Supabase, migrations run as a role that is not a superuser.
 */
export async function createDatabase(): Promise<TestDatabase> {
  const root = process.env.TEST_DATABASE_URL;
  if (!root) throw new Error('TEST_DATABASE_URL is not set. Run this through pnpm test:db');
  const name = `sealhand_${randomUUID().replaceAll('-', '')}`;
  const urlFor = (user: string): string => {
    const url = new URL(root);
    url.username = user;
    url.password = 'local-test-only';
    url.pathname = `/${name}`;
    return url.href;
  };
  const quiet = { onnotice: () => undefined };

  const server = postgres(root, { max: 1, ...quiet });
  // Roles belong to the whole server, so parallel test files must take turns creating them.
  await server.begin(async (sql) => {
    await sql`select pg_advisory_xact_lock(1)`;
    await sql.unsafe(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'migrator') then
        create role migrator login password 'local-test-only' createrole createdb bypassrls;
      end if;
    end $$`);
  });
  await server.unsafe(`create database ${name} owner migrator`);

  const setup = postgres(new URL(`/${name}`, root).href, { max: 1, ...quiet });
  await setup.unsafe(`
    create schema auth;
    create table auth.users (
      id uuid primary key, created_at timestamptz default now(), updated_at timestamptz default now());
    grant usage on schema auth to migrator;
    grant select, insert, update, delete, references on auth.users to migrator;`);

  const admin = postgres(urlFor('migrator'), { max: 4, ...quiet });
  const files = (await readdir(migrations)).filter((file) => file.endsWith('.sql')).sort();
  // Same reason as above: migrations touch the server-wide roles.
  await server.begin(async (lock) => {
    await lock`select pg_advisory_xact_lock(1)`;
    for (const file of files) {
      const text = await readFile(new URL(file, migrations), 'utf8');
      await admin.begin((sql) => sql.unsafe(text));
    }
    await admin.unsafe(`alter role sealhand_api login password 'local-test-only'`);
    // Outside Cloudflare nothing closes a finished request's connection, so the server does.
    await admin.unsafe(`alter role sealhand_api set idle_session_timeout = '2s'`);
  });

  const api = postgres(urlFor('sealhand_api'), { max: 50, ...quiet });
  return {
    admin,
    api,
    apiUrl: urlFor('sealhand_api'),
    adminUrl: urlFor('migrator'),
    async disconnect() {
      await Promise.all([api.end(), admin.end(), setup.end(), server.end()]);
    },
    async close() {
      await Promise.all([api.end(), admin.end(), setup.end()]);
      await server.unsafe(`drop database ${name} with (force)`);
      await server.end();
    },
  };
}
