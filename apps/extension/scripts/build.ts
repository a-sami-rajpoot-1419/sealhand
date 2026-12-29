/**
 * Builds the extension for each browser. The packages for the stores go to `dist`. With SEALHAND_SITE
 * set, it builds a version for the tests in `dist-test` that talks to that address, and no package.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import packageJson from '../package.json' with { type: 'json' };
import { zip } from './zip.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const forTests = process.env.SEALHAND_SITE !== undefined;
const out = join(root, forTests ? 'dist-test' : 'dist');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const browser of ['chromium', 'firefox']) {
  const outDir = join(out, browser);
  await build({ root, mode: browser, logLevel: 'warn', build: { outDir } });
  if (forTests) continue;
  const entries = await readdir(outDir, { recursive: true, withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(outDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
  const files = await Promise.all(
    names.map(async (name) => ({ name, bytes: await readFile(join(outDir, name)) })),
  );
  await writeFile(join(out, `sealhand-${browser}-${packageJson.version}.zip`), zip(files));
}
