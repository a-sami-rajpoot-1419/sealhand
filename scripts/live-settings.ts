/**
 * Prepares and checks .env.production, the keys of the live site. It names what is missing or looks
 * wrong, and never prints a value.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { generateKeyPair, keyPairFrom } from '../packages/crypto/src/index.ts';
import { REPORT_RECIPIENT } from '../packages/shared/src/index.ts';

const root = join(import.meta.dirname, '..');
const file = process.argv[2] ?? join(root, '.env.production');
const say = (text: string): boolean => process.stdout.write(`${text}\n`);

const fresh = readFileSync(join(root, '.env.production.example'), 'utf8')
  .replace(/^HASH_KEY=$/m, `HASH_KEY=${randomBytes(32).toString('base64')}`)
  .replace(/^API_DATABASE_PASSWORD=$/m, `API_DATABASE_PASSWORD=${randomBytes(32).toString('hex')}`);
try {
  // "wx" never overwrites, so a HASH_KEY in use cannot be lost here.
  writeFileSync(file, fresh, { mode: 0o600, flag: 'wx' });
  say(`Made ${file}`);
} catch (error) {
  if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
}

// Added on its own, because a file made by an earlier version has no such line.
if (!parseEnv(readFileSync(file, 'utf8')).REPORT_KEY) {
  const { identity } = await generateKeyPair();
  appendFileSync(file, `\nREPORT_KEY=${identity}\n`);
  say('Added REPORT_KEY, which opens the keys that people share in a report.');
}

const env = parseEnv(readFileSync(file, 'utf8'));
const reportRecipient = env.REPORT_KEY
  ? await keyPairFrom(env.REPORT_KEY).then(
      ({ recipient }) => recipient,
      () => null,
    )
  : null;
const project = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(env.SUPABASE_URL ?? '')?.[1];

function adminProblem(value: string): string | null {
  if (/[[\]]/.test(value)) return 'still has a [placeholder] in it';
  if (!URL.canParse(value)) return 'is not an address. Does the password have special characters?';
  const { protocol, hostname, port, username, password } = new URL(value);
  if (!/^postgres(ql)?:$/.test(protocol) || !password)
    return 'must be postgresql://… with password';
  if (!hostname.endsWith('.pooler.supabase.com') || port !== '5432') {
    return 'must be the "Session pooler" address, with port 5432';
  }
  return project && username !== `postgres.${project}` ? 'belongs to another project' : null;
}

const matches =
  (pattern: RegExp, problem: string) =>
  (value: string): string | null =>
    pattern.test(value) ? null : problem;

const CHECKS: Record<string, (value: string) => string | null> = {
  SUPABASE_URL: () => (project ? null : 'must look like https://….supabase.co, with nothing after'),
  SUPABASE_SECRET_KEY: matches(/^sb_secret_\S{20,}$/, 'must start with sb_secret_'),
  ADMIN_DATABASE_URL: adminProblem,
  SUPABASE_ACCESS_TOKEN: matches(/^sbp_\S{20,}$/, 'must start with sbp_'),
  BREVO_SMTP_LOGIN: matches(/^\S+@\S+$/, 'must look like an email address'),
  BREVO_SMTP_KEY: matches(
    /^xsmtpsib-\S{20,}$/,
    'must start with xsmtpsib-. An API key does not work',
  ),
  BREVO_API_KEY: matches(
    /^xkeysib-\S{20,}$/,
    'must start with xkeysib-. The SMTP key does not work',
  ),
  EMAIL_SENDER: matches(/^\S+@\S+\.\S+$/, 'must be an email address'),
  HASH_KEY: matches(/^\S{43,}$/, 'is too short'),
  REPORT_KEY: () =>
    reportRecipient === null
      ? 'is not a key'
      : reportRecipient === REPORT_RECIPIENT
        ? null
        : `does not fit REPORT_RECIPIENT in packages/shared/src/reports.ts. Set that to:\n${reportRecipient}`,
  API_DATABASE_PASSWORD: matches(/^[0-9a-f]{64}$/, 'must be the generated value'),
};

/** The site runs without these. */
const OPTIONAL = new Set(['BREVO_API_KEY']);

const problems: string[] = [];
for (const [name, check] of Object.entries(CHECKS)) {
  const value = env[name];
  if (!value && OPTIONAL.has(name)) {
    say(`empty  ${name}, so no email is sent about reports`);
    continue;
  }
  const problem = value ? check(value) : 'is empty';
  if (problem) problems.push(name);
  say(`${problem ? 'TO DO' : 'ok   '}  ${name}${problem ? ` ${problem}` : ''}`);
}

// Other people on this computer could read it otherwise. Editors sometimes reset this.
if ((statSync(file).mode & 0o077) !== 0) {
  chmodSync(file, 0o600);
  say('Closed the file to other users of this computer.');
}
if (spawnSync('git', ['check-ignore', '-q', file], { cwd: root }).status !== 0) {
  problems.push('git');
  say('DANGER git does not ignore this file. Do not commit before that is fixed.');
}
if (problems.length > 0) process.exitCode = 1;
else say('Everything looks right. Nothing was sent anywhere.');
