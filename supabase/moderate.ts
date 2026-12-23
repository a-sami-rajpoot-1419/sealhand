/**
 * Handles abuse reports. Run by an operator with database access: there is no admin page or admin
 * API, so there is none to attack.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

const HELP = `Usage: pnpm moderate <command>

  reports            Open reports, oldest first
  takedown <file>    Stop a file, resolve its reports and block its sender
  dismiss <file>     Close a file's reports and leave it alone
  blocks             Senders who are blocked now
  unblock <sender>   Lift a block

<file> is a link or the id in it. We cannot open files, so judge by the report.
This is for the local database. For the live one, use: pnpm live:moderate <command>`;

/** Reports come from strangers, and a raw escape code could rewrite what the terminal shows. */
const plain = (text: string): string =>
  text.replaceAll(/[^\P{C}\n]/gu, '?').replaceAll('\n', '\n      ');

function fileId(text = ''): string {
  const id = /^(?:.*\/s\/)?([A-Za-z0-9_-]{22})(?:#.*)?$/.exec(text)?.[1];
  if (!id) throw new Error('Give a link, or the 22-character id in it.');
  return id;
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
    }[]
  >`
    select r.share_id, r.reason, r.details, r.contact, r.created_at, s.state, s.size_bytes,
      coalesce((select b.strikes from app.blocks b where b.subject = s.sender_hash), 0) as strikes
    from app.abuse_reports r left join app.shares s on s.id = r.share_id
    where r.outcome is null order by r.created_at limit 100`;
  if (rows.length === 0) return 'No open reports.';
  return rows
    .map((row) =>
      [
        `${row.share_id}  ${row.reason}  ${row.created_at.toISOString()}`,
        `  File: ${row.state ?? 'already deleted'}, ${row.size_bytes ?? '?'} bytes. Earlier takedowns of this sender: ${row.strikes}`,
        ...(row.details ? [`  Says: ${plain(row.details)}`] : []),
        ...(row.contact ? [`  Contact: ${plain(row.contact)}`] : []),
      ].join('\n'),
    )
    .join('\n\n');
}

async function blocks(sql: postgres.Sql): Promise<string> {
  const rows = await sql<{ subject: Buffer; strikes: number; blocked_until: Date }[]>`
    select * from app.blocks where blocked_until > now() order by blocked_until desc limit 100`;
  if (rows.length === 0) return 'Nobody is blocked.';
  return rows
    .map(
      (row) =>
        `${row.subject.toString('hex')}  strikes ${row.strikes}, until ${row.blocked_until.toISOString()}`,
    )
    .join('\n');
}

async function run(sql: postgres.Sql, command: string, argument?: string): Promise<string> {
  switch (command) {
    case 'reports':
      return reports(sql);
    case 'takedown': {
      const id = fileId(argument);
      await sql`select app.take_down(${id})`;
      return `Stopped ${id}. Its stored data goes at the next cleanup, within 15 minutes.`;
    }
    case 'dismiss': {
      const id = fileId(argument);
      const [row] = await sql<{ closed: number }[]>`select app.dismiss_reports(${id}) as closed`;
      return `Closed ${row?.closed ?? 0} report(s) about ${id}.`;
    }
    case 'blocks':
      return blocks(sql);
    case 'unblock': {
      if (!/^[0-9a-f]{64}$/.test(argument ?? '')) throw new Error('Copy the sender from "blocks".');
      const { count } = await sql`
        delete from app.blocks where subject = decode(${argument ?? ''}, 'hex')`;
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
    process.stdout.write(`${await run(sql, command, argument)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}
