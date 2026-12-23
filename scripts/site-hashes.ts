/**
 * Lists the SHA-256 of every file of the built site. The same source gives the same list on any
 * computer, so anyone can check that a live site serves the published code:
 *
 *   pnpm build && pnpm site:hashes                         print the list
 *   pnpm build && pnpm site:check https://sealhand.example  compare a live site with it
 *
 * This checks what the site sent to this computer. A hacked server could still send something else
 * to one chosen person.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
/** Instructions for the host, which it applies and does not serve. */
const HOST_FILES = new Set(['_headers', '_redirects']);
/** For a minute or so after an update, some of the host's servers still answer with the old version. */
const ROUNDS = 10;
const WAIT_MS = 10_000;
const say = (text: string): boolean => process.stdout.write(`${text}\n`);

const entries = await readdir(dist, { recursive: true, withFileTypes: true });
const files = entries
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();
if (!files.includes('index.html')) throw new Error('Build the site first: pnpm build');

const hashes = new Map<string, string>();
for (const file of files) hashes.set(file, sha256(await readFile(join(dist, file))));

const site = process.argv[2];
if (!site) {
  for (const [file, hash] of hashes) say(`${hash}  ${file}`);
} else {
  let left = [...hashes].filter(([file]) => !HOST_FILES.has(file));
  const count = left.length;
  for (let round = 1; ; round++) {
    const problems = await differences(site, left);
    left = left.filter(([file]) => problems.has(file));
    if (left.length === 0) {
      say(`All ${count} files match.`);
      break;
    }
    if (round === ROUNDS) {
      for (const [file, problem] of problems) say(`DIFFERENT  ${file}  ${problem}`);
      say(`${left.length} files differ from this source.`);
      process.exitCode = 1;
      break;
    }
    await sleep(WAIT_MS);
  }
}

async function differences(
  origin: string,
  expected: [file: string, hash: string][],
): Promise<Map<string, string>> {
  const problems = new Map<string, string>();
  for (const [file, hash] of expected) {
    try {
      const response = await fetch(new URL(file === 'index.html' ? '/' : `/${file}`, origin), {
        signal: AbortSignal.timeout(15_000),
      });
      const body = await response.bytes();
      if (!response.ok) problems.set(file, `answered ${response.status}`);
      else if (sha256(body) !== hash) problems.set(file, 'other content');
    } catch (error) {
      problems.set(file, error instanceof Error ? error.message : String(error));
    }
  }
  return problems;
}
