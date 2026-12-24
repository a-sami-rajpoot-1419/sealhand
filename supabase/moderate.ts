/**
 * Handles abuse reports. Run by an operator with database access: there is no admin page or admin
 * API, so there is none to attack.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { open as openFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { FileMetadata } from '@sealhand/crypto';
import postgres from 'postgres';

const SITE = 'https://sealhand.abdulsamibinanwar.workers.dev';

const HELP = `Usage: pnpm moderate <command>

  reports            Open reports, oldest first
  link <file>        Make a link that opens the review page for one file, once
  open <file>        Decrypt a file whose key the reporter shared, to check it
  takedown <file>    Stop a file and close its reports. Blocks nobody
  block <file>       Block the sender of a file you opened and took down
  dismiss <file>     Close a file's reports and leave it alone
  blocks             Senders who are blocked now
  unblock <sender>   Lift a block. Takes the code from "blocks", or the file that led to it

<file> is a link or the id in it. Only "open" can look inside, and only with a shared key.
This is for the local database. For the live one, use: pnpm live:moderate <command>`;

/** Reports come from strangers, and a raw escape code could rewrite what the terminal shows. */
const plain = (text: string): string =>
  text.replaceAll(/[^\P{C}\n]/gu, '?').replaceAll('\n', '\n      ');

function fileId(text = ''): string {
  const id = /^(?:.*\/s\/)?([A-Za-z0-9_-]{22})(?:#.*)?$/.exec(text)?.[1];
  if (!id) throw new Error('Give a link, or the 22-character id in it.');
  return id;
}

/** Where checked files go. Outside the project, and readable by this user only. */
const REVIEW_FOLDER = process.env.REVIEW_FOLDER ?? join(homedir(), 'sealhand-review');
const TEXT_SHOWN = 2000;

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See docs/operations.md.`);
  return value;
}

/** Downloads the parts one after another, so a large file is never whole in memory. */
function storedParts(id: string, count: number): ReadableStream<Uint8Array> {
  const base = `${setting('SUPABASE_URL')}/storage/v1/object/authenticated/ciphertext/${id}`;
  const headers = { apikey: setting('SUPABASE_SECRET_KEY') };
  let part = 0;
  return new ReadableStream({
    async pull(controller) {
      if (part === count) {
        controller.close();
        return;
      }
      const signal = AbortSignal.timeout(120_000);
      const response = await fetch(`${base}/${part}`, { headers, signal });
      if (!response.ok) throw new Error(`Storage answered ${response.status}.`);
      part++;
      controller.enqueue(new Uint8Array(await response.arrayBuffer()));
    },
  });
}

/** Tries each shared key, because anyone can send a wrong one. */
async function unlock(
  keys: Buffer[],
  id: string,
  sealedMetadata: Buffer,
): Promise<{ identity: string; metadata: FileMetadata }> {
  const { decryptMetadata, openReportKey } = await import('@sealhand/crypto');
  const operator = setting('REPORT_KEY');
  let last: unknown;
  for (const key of keys) {
    try {
      const identity = await openReportKey(new Uint8Array(key), id, operator);
      return {
        identity,
        metadata: await decryptMetadata(new Uint8Array(sealedMetadata), identity),
      };
    } catch (error) {
      last = error;
    }
  }
  throw new Error('No shared key opens this file. A reporter may have sent a wrong one.', {
    cause: last,
  });
}

/** Saves the file under a name that no program opens by itself, and never runs or shows it. */
async function review(sql: postgres.Sql, id: string): Promise<string> {
  const rows = await sql<{ sealed_key: Buffer; sealed_metadata: Buffer; part_count: number }[]>`
    select r.sealed_key, s.sealed_metadata, s.part_count
    from app.abuse_reports r join app.shares s on s.id = r.share_id
    where r.share_id = ${id} and r.sealed_key is not null and s.blobs_deleted_at is null
    order by r.created_at`;
  const [first] = rows;
  // Loaded only here, because every other command would wait for it.
  const { decryptFile, isText } = await import('@sealhand/crypto');
  if (!first) throw new Error('Nobody shared a key for this file, or its copy is already deleted.');
  const { identity, metadata } = await unlock(
    rows.map((row) => row.sealed_key),
    id,
    first.sealed_metadata,
  );
  mkdirSync(REVIEW_FOLDER, { recursive: true, mode: 0o700 });
  const path = join(REVIEW_FOLDER, `${id}.suspect`);
  rmSync(path, { force: true });
  const file = await openFile(path, 'wx+', 0o600);
  let text: string | null = null;
  try {
    const content = await decryptFile(storedParts(id, first.part_count), identity, metadata);
    for await (const chunk of content) await file.write(chunk);
    if (isText(metadata)) {
      const { buffer } = await file.read({ buffer: Buffer.alloc(metadata.size), position: 0 });
      text = buffer.toString('utf8');
    }
  } catch (error) {
    // A partly checked file must not look like a finished one.
    rmSync(path, { force: true });
    throw error;
  } finally {
    await file.close();
  }
  await sql`select app.mark_reviewed(${id})`;
  const lines = [
    `Saved to ${path}. It may be harmful: do not open it on a computer you care about.`,
    `  Name: ${plain(metadata.name)}`,
    `  Type: ${plain(metadata.type || 'not given')}, ${metadata.size} bytes`,
  ];
  if (text !== null) {
    lines.push(`  Text: ${plain(text.slice(0, TEXT_SHOWN))}${text.length > TEXT_SHOWN ? '…' : ''}`);
  }
  lines.push('Our copy goes within 15 minutes. Delete yours when you have decided.');
  return lines.join('\n');
}

async function reports(sql: postgres.Sql): Promise<string> {
  const rows = await sql<
    {
      share_id: string;
      reason: string;
      details: string | null;
      contact: string | null;
      created_at: Date;
      state: string | null;
      size_bytes: string | null;
      strikes: number;
      can_open: boolean;
    }[]
  >`
    select r.share_id, r.reason, r.details, r.contact, r.created_at, s.state, s.size_bytes,
      coalesce((select b.strikes from app.blocks b where b.subject = s.sender_hash), 0) as strikes,
      r.sealed_key is not null and s.id is not null and s.blobs_deleted_at is null as can_open
    from app.abuse_reports r left join app.shares s on s.id = r.share_id
    where r.outcome is null order by r.created_at limit 100`;
  if (rows.length === 0) return 'No open reports.';
  return rows
    .map((row) =>
      [
        `${row.share_id}  ${row.reason}  ${row.created_at.toISOString()}`,
        `  File: ${row.state ?? 'already deleted'}, ${row.size_bytes ?? '?'} bytes. Earlier blocks of this sender: ${row.strikes}`,
        `  Key: ${row.can_open ? 'shared, so "open" works' : 'not shared, or the copy is gone'}`,
        ...(row.details ? [`  Says: ${plain(row.details)}`] : []),
        ...(row.contact ? [`  Contact: ${plain(row.contact)}`] : []),
      ].join('\n'),
    )
    .join('\n\n');
}

async function blocks(sql: postgres.Sql): Promise<string> {
  const rows = await sql<
    { subject: Buffer; strikes: number; blocked_until: Date; share_id: string | null }[]
  >`
    select * from app.blocks where blocked_until > now() order by blocked_until desc limit 100`;
  if (rows.length === 0) return 'Nobody is blocked.';
  return rows
    .map(
      (row) =>
        `${row.subject.toString('hex')}  strikes ${row.strikes}, until ${row.blocked_until.toISOString()}, file ${row.share_id ?? 'not recorded'}`,
    )
    .join('\n');
}

async function run(
  sql: postgres.Sql,
  local: boolean,
  command: string,
  argument?: string,
): Promise<string> {
  switch (command) {
    case 'reports':
      return reports(sql);
    case 'takedown': {
      const id = fileId(argument);
      await sql`select app.take_down(${id})`;
      return `Stopped ${id}. Nobody is blocked. The stored copy goes within 15 minutes, or once you have opened it if a key was shared.`;
    }
    case 'link': {
      const id = fileId(argument);
      const token = randomBytes(32).toString('base64url');
      const hash = createHash('sha256').update(token).digest();
      await sql`select * from api.add_review_link(${id}, ${hash})`;
      const site = process.env.APP_ORIGIN ?? (local ? 'http://localhost:5173' : SITE);
      return `${site}/review#${token}\nIt works once. Whoever opens it first can decide about this file.`;
    }
    case 'open':
      return review(sql, fileId(argument));
    case 'block': {
      const id = fileId(argument);
      await sql`select app.block_sender(${id})`;
      return `Blocked the sender of ${id}. They can object: "unblock ${id}" lifts it.`;
    }
    case 'dismiss': {
      const id = fileId(argument);
      const [row] = await sql<{ closed: number }[]>`select app.dismiss_reports(${id}) as closed`;
      return `Closed ${row?.closed ?? 0} report(s) about ${id}.`;
    }
    case 'blocks':
      return blocks(sql);
    case 'unblock': {
      const { count } = /^[0-9a-f]{64}$/.test(argument ?? '')
        ? await sql`delete from app.blocks where subject = decode(${argument ?? ''}, 'hex')`
        : await sql`delete from app.blocks where share_id = ${fileId(argument)}`;
      return count ? 'Unblocked.' : 'That sender is not blocked.';
    }
    default:
      throw new Error(HELP);
  }
}

const [command, argument] = process.argv.slice(2);
if (!command || command === 'help') {
  process.stdout.write(`${HELP}\n`);
} else {
  const address = process.env.ADMIN_DATABASE_URL;
  if (!address) throw new Error('ADMIN_DATABASE_URL is not set. See supabase/.env.example.');
  const local = ['localhost', '127.0.0.1'].includes(new URL(address).hostname);
  // A remote database must prove that it is Supabase's.
  const ca = readFileSync(join(import.meta.dirname, 'ca.crt'), 'utf8');
  const sql = postgres(address, { max: 1, ssl: local ? false : { ca, rejectUnauthorized: true } });
  try {
    // The administrator can do anything, so step down to the role that only reaches our tables.
    await sql`set role sealhand_definer`;
    process.stdout.write(`${await run(sql, local, command, argument)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}
