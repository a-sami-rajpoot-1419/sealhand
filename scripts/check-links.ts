/** Fails when a document links to a file or heading that does not exist. */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = join(import.meta.dirname, '..');
const files = [...globSync('*.md', { cwd: root }), ...globSync('docs/*.md', { cwd: root })];

/** As GitHub names headings. */
const anchors = (text: string): Set<string> =>
  new Set(
    [...text.matchAll(/^#+ (.+)$/gm)].map(([, title = '']) =>
      title
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{N}\s_-]/gu, '')
        .replaceAll(' ', '-'),
    ),
  );

let wrong = 0;
for (const file of files) {
  const text = readFileSync(join(root, file), 'utf8');
  for (const [, link = ''] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?|mailto):/.test(link)) continue;
    const [path = '', anchor] = link.split('#');
    const target = path ? resolve(root, dirname(file), path) : join(root, file);
    const found =
      existsSync(target) && (!anchor || anchors(readFileSync(target, 'utf8')).has(anchor));
    if (found) continue;
    wrong++;
    process.stdout.write(`${file}: ${link} does not exist\n`);
  }
}
if (wrong > 0) process.exitCode = 1;
else process.stdout.write(`Links in ${files.length} documents are fine\n`);
