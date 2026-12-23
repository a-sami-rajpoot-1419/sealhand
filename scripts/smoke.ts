/**
 * Checks that a live site works, without writing anything: pages, content policy, API and database.
 *   pnpm live:smoke https://the-address
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { SITE } from '../apps/web/src/content/site.ts';

const site = process.argv[2] ?? SITE.origin;
/** A new version takes a moment to reach every place, and a phone line can drop a request. */
const ATTEMPTS = 5;

type Check = (response: Response) => Promise<boolean> | boolean;
const header =
  (name: string, part: string): Check =>
  (r) =>
    r.headers.get(name)?.includes(part) === true;

const CHECKS: [name: string, path: string, init: RequestInit, check: Check][] = [
  ['the home page', '/', {}, async (r) => r.ok && (await r.text()).includes('Sealhand')],
  ['the content policy', '/', {}, header('content-security-policy', "default-src 'none'")],
  ['the API', '/api/health', {}, (r) => r.ok],
  // The public log is read from the database, so this fails when the database cannot be reached.
  [
    'the database',
    '/api/receipts/checkpoints',
    {},
    async (r) => r.ok && 'checkpoints' in ((await r.json()) as object),
  ],
  // Without a session this must be refused, which also needs the Worker's settings to be right.
  ['refusing strangers', '/api/account/vault', {}, (r) => r.status === 401],
  [
    'refusing other sites',
    '/api/account/sign-out',
    { method: 'POST', headers: { origin: 'https://example.com' } },
    (r) => r.status === 403,
  ],
];

async function passes(path: string, init: RequestInit, check: Check): Promise<string | null> {
  let problem = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const response = await fetch(new URL(path, site), {
        ...init,
        signal: AbortSignal.timeout(15_000),
      });
      const { status } = response;
      if (await check(response)) return null;
      problem = `answered ${status}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (attempt < ATTEMPTS) await sleep(1000 * 2 ** attempt);
  }
  return problem;
}

const results = await Promise.all(
  CHECKS.map(async ([name, path, init, check]) => [name, await passes(path, init, check)] as const),
);
for (const [name, problem] of results) {
  process.stdout.write(
    `${problem === null ? 'ok    ' : 'FAILED'}  ${name}${problem ? `: ${problem}` : ''}\n`,
  );
}
if (results.some(([, problem]) => problem !== null)) process.exitCode = 1;
