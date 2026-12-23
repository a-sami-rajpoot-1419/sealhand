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
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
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
  let wrong = 0;
  for (const [file, hash] of hashes) {
    // Instructions for the host, which it applies and does not serve.
    if (file === '_headers') continue;
    const response = await fetch(new URL(file === 'index.html' ? '/' : `/${file}`, site));
    const same = response.ok && sha256(await response.bytes()) === hash;
    if (!same) {
      wrong++;
      say(`DIFFERENT  ${file}`);
    }
  }
  say(wrong ? `${wrong} files differ from this source.` : `All ${hashes.size - 1} files match.`);
  if (wrong) process.exitCode = 1;
}
