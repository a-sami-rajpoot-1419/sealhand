/** Fails while anything a live site needs is still a placeholder. Run before every release. */
import { readFile } from 'node:fs/promises';
import { OPERATOR, SITE } from '../apps/web/src/content/site.ts';

const DAY = 24 * 60 * 60 * 1000;
const problems: string[] = [];

for (const [name, value] of Object.entries(OPERATOR)) {
  if (value.startsWith('['))
    problems.push(`${name} is not filled in (apps/web/src/content/site.ts)`);
}
if (!OPERATOR.email.includes('@')) problems.push('the contact email is not an email address');

const { protocol, hostname } = new URL(SITE.origin);
if (protocol !== 'https:' || hostname.endsWith('.example')) {
  problems.push('the address of the site is not filled in (apps/web/src/content/site.ts)');
}
const daysLeft = (Date.parse(SITE.securityContactExpires) - Date.now()) / DAY;
// RFC 9116 recommends less than a year, so that old contacts do not live on.
if (!(daysLeft > 30 && daysLeft < 366)) {
  problems.push('securityContactExpires must be between 30 days and a year from now');
}
const wrangler = await readFile(new URL('../apps/api/wrangler.jsonc', import.meta.url), 'utf8');
const production = wrangler.slice(wrangler.indexOf('"production": {'));
if (!production.includes(`"APP_ORIGIN": "${SITE.origin}"`)) {
  problems.push('the Worker and the site have different addresses (apps/api/wrangler.jsonc)');
}
if (/"id": "0{32}"/.test(production)) {
  problems.push('the production database is not set (apps/api/wrangler.jsonc)');
}

for (const problem of problems) process.stdout.write(`NOT READY  ${problem}\n`);
if (problems.length > 0) process.exitCode = 1;
else process.stdout.write('Nothing is left to fill in.\n');
