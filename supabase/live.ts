/**
 * Brings the hosted services in line with this repository: Supabase's settings, the Worker's login to
 * the database, the pooled connection to it and the Worker's secrets. Run it after the migrations, and
 * again whenever something here or in .env.production changes. Repeating it is harmless.
 *
 * It never prints a value from .env.production, except the id of the connection, which is not secret.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import postgres from 'postgres';

const SITE = 'https://sealhand.abdulsamibinanwar.workers.dev';
const NAME = 'sealhand-production';
const API_DIRECTORY = join(import.meta.dirname, '../apps/api');
const CA_FILE = join(import.meta.dirname, 'ca.crt');

const say = (text: string): boolean => process.stdout.write(`${text}\n`);

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Run: pnpm live:check`);
  return value;
}

const project = new URL(setting('SUPABASE_URL')).hostname.split('.')[0] ?? '';

async function supabase(method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`https://api.supabase.com/v1/projects/${project}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${setting('SUPABASE_ACCESS_TOKEN')}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  // The answer can repeat what was sent, so only its status is shown.
  if (!response.ok) throw new Error(`Supabase refused ${method} ${path}: ${response.status}`);
  return response.json();
}

async function supabaseSettings(): Promise<void> {
  const template = readFileSync(join(import.meta.dirname, 'templates/code.html'), 'utf8');
  // The code makes every subject different, so mail programs do not hide it behind an older email.
  const subject = 'Your Sealhand code: {{ .Token }}';
  await supabase('PATCH', '/config/auth', {
    site_url: SITE,
    uri_allow_list: '',
    disable_signup: false,
    external_anonymous_users_enabled: false,
    mailer_autoconfirm: false,
    mailer_otp_length: 8,
    mailer_otp_exp: 900,
    password_min_length: 32,
    mfa_totp_enroll_enabled: true,
    mfa_totp_verify_enabled: true,
    mailer_subjects_magic_link: subject,
    mailer_templates_magic_link_content: template,
    mailer_subjects_confirmation: subject,
    mailer_templates_confirmation_content: template,
    smtp_host: 'smtp-relay.brevo.com',
    smtp_port: '587',
    smtp_user: setting('BREVO_SMTP_LOGIN'),
    smtp_pass: setting('BREVO_SMTP_KEY'),
    smtp_admin_email: setting('EMAIL_SENDER'),
    smtp_sender_name: 'Sealhand',
    smtp_max_frequency: 60,
    // Per hour, for everyone together. Brevo's free plan sends 300 a day.
    rate_limit_email_sent: 60,
    // Without this, all visitors would share one limit, because every request comes from the Worker.
    security_sb_forwarded_for_enabled: true,
  });
  // Turns the public data API off. The Worker talks to the database directly.
  await supabase('PATCH', '/postgrest', { db_schema: '' });
  const encryption = (await supabase('GET', '/ssl-enforcement')) as {
    currentConfig: { database: boolean };
  };
  if (!encryption.currentConfig.database) {
    await supabase('PUT', '/ssl-enforcement', { requestedConfig: { database: true } });
    // This restarts the database, but only some seconds after the answer.
    await sleep(30_000);
  }
}

/** What Postgres stores for a password, so that the password itself never reaches the server's log. */
function verifier(password: string): string {
  const salt = randomBytes(16);
  const rounds = 4096;
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const keyed = (text: string): Buffer => createHmac('sha256', salted).update(text).digest();
  const stored = createHash('sha256').update(keyed('Client Key')).digest('base64');
  return `SCRAM-SHA-256$${rounds}:${salt.toString('base64')}$${stored}:${keyed('Server Key').toString('base64')}`;
}

/** A database that is starting refuses everyone for up to a minute. */
async function whenReady(sql: postgres.Sql): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await sql`select 1`;
      return;
    } catch (error) {
      if (attempt === 12) throw error;
      await sleep(5000);
    }
  }
}

async function databaseLogin(): Promise<void> {
  const sql = postgres(setting('ADMIN_DATABASE_URL'), {
    max: 1,
    ssl: { ca: readFileSync(CA_FILE, 'utf8'), rejectUnauthorized: true },
  });
  try {
    await whenReady(sql);
    // Only base64 and digits, so it is safe inside the quotes that this statement needs.
    await sql.unsafe(
      `alter role sealhand_api login password '${verifier(setting('API_DATABASE_PASSWORD'))}'`,
    );
    await sql`alter role sealhand_api set statement_timeout = '5s'`;
  } finally {
    await sql.end();
  }
}

const wrangler = (arguments_: string[], input?: string): string =>
  execFileSync('pnpm', ['exec', 'wrangler', ...arguments_], {
    cwd: API_DIRECTORY,
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

async function cloudflare<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { token } = JSON.parse(wrangler(['auth', 'token', '--json'])) as { token?: string };
  if (!token) throw new Error('Not signed in to Cloudflare. Run: wrangler login');
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const reply = (await response.json()) as {
    success: boolean;
    errors: { code: number; message: string }[];
    result: T;
  };
  if (reply.success) return reply.result;
  const reasons = reply.errors.map(({ code, message }) => `${code} ${message}`).join('; ');
  throw new Error(`Cloudflare refused ${method} ${path.replace(/[0-9a-f]{32}/g, '…')}: ${reasons}`);
}

interface Named {
  id: string;
  name: string;
}

async function databaseConnection(): Promise<string> {
  const accounts = await cloudflare<Named[]>('GET', '/accounts');
  const [account] = accounts;
  if (!account || accounts.length > 1) throw new Error('Expected one Cloudflare account');
  const base = `/accounts/${account.id}`;

  const ca = readFileSync(CA_FILE, 'utf8');
  // A new certificate file gets a new name, and so replaces the old one in the connection below.
  const caName = `supabase-${createHash('sha256').update(ca).digest('hex').slice(0, 12)}`;
  const known = await cloudflare<Named[]>('GET', `${base}/mtls_certificates`);
  const certificate =
    known.find(({ name }) => name === caName) ??
    (await cloudflare<Named>('POST', `${base}/mtls_certificates`, {
      ca: true,
      certificates: ca,
      name: caName,
    }));

  const connection = {
    name: NAME,
    origin: {
      scheme: 'postgresql',
      host: `db.${project}.supabase.co`,
      port: 5432,
      database: 'postgres',
      user: 'sealhand_api',
      password: setting('API_DATABASE_PASSWORD'),
    },
    // The rules must see the latest data.
    caching: { disabled: true },
    mtls: { ca_certificate_id: certificate.id, sslmode: 'verify-full' },
  };
  const existing = (await cloudflare<Named[]>('GET', `${base}/hyperdrive/configs`)).find(
    ({ name }) => name === NAME,
  );
  // Cloudflare connects to the database before it accepts this.
  const saved = existing
    ? await cloudflare<Named>('PUT', `${base}/hyperdrive/configs/${existing.id}`, connection)
    : await cloudflare<Named>('POST', `${base}/hyperdrive/configs`, connection);
  return saved.id;
}

function workerSecrets(): void {
  const names = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'HASH_KEY'];
  // Optional: without it the site works, but nobody is told about a report.
  if (process.env.BREVO_API_KEY) names.push('BREVO_API_KEY');
  const values = Object.fromEntries(names.map((name) => [name, setting(name)]));
  wrangler(['secret', 'bulk', '--env', 'production'], JSON.stringify(values));
}

await supabaseSettings();
say('ok  Supabase settings');
await databaseLogin();
say("ok  the Worker's login to the database");
const id = await databaseConnection();
say(`ok  database connection. In apps/api/wrangler.jsonc, "production" needs "id": "${id}"`);
workerSecrets();
say("ok  the Worker's secrets");
