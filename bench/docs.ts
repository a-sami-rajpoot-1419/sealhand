/** Writes docs/benchmarks.md from results/published.json, so that the text cannot differ from the data. */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { percentile, type Results } from './results.ts';

const here = import.meta.dirname;
const target = join(here, '../docs/benchmarks.md');
const { samples, memory, machine, versions, ...about } = JSON.parse(
  await readFile(join(here, 'results/published.json'), 'utf8'),
) as Results;

const NAMES: Record<string, string> = {
  sealhand: 'Sealhand',
  hat: 'hat.sh',
  webcrypto: 'Built-in AES-GCM',
  age: 'age program',
  chromium: 'Chromium',
  firefox: 'Firefox',
  webkit: 'WebKit',
  native: 'no browser',
};
const nameOf = (id: string): string => NAMES[id] ?? id;
const table = (head: string[], rows: (string | number)[][]): string =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

const times = (operation: string, wanted: (engine: string) => boolean): string =>
  table(
    ['Where', 'Method', 'Size', 'Median', '95% within', 'Speed', 'Runs'],
    samples
      .filter((s) => s.operation === operation && wanted(s.engine))
      .map(({ engine, method, megabytes, ms }) => {
        const median = percentile(ms, 0.5);
        return [
          nameOf(engine),
          nameOf(method),
          megabytes ? `${megabytes} MB` : '-',
          `${median.toFixed(0)} ms`,
          `${percentile(ms, 0.95).toFixed(0)} ms`,
          megabytes ? `${((megabytes * 1000) / median).toFixed(0)} MB/s` : '-',
          ms.length,
        ];
      }),
  );
const main = (engine: string): boolean => engine === 'chromium' || engine === 'native';

const text = `# Benchmarks

Written by \`pnpm bench:docs\` from \`bench/results/published.json\`, which holds every single run.

Measured on ${about.date} at commit \`${about.commit}\`${about.changed ? ' **with uncommitted changes**' : ''}, on ${machine.cpu}, ${machine.cores} threads, ${machine.memoryGiB} GiB of memory, ${machine.system}, ${machine.governor ? `power setting "${machine.governor}", ` : ''}load ${machine.loadAtStart.toFixed(1)} at the start. This was a laptop in normal use, not a quiet test machine.${about.note ? `\n\n**${about.note}**` : ''}

Versions: ${Object.entries(versions)
  .map(([name, version]) => `${NAMES[name] ?? name} ${version}`)
  .join(', ')}.

## Repeat it

\`\`\`bash
pnpm --filter @sealhand/bench exec playwright install chromium
pnpm bench        # about a minute, prints only
pnpm bench:full   # all browsers and sizes. Needs AGE_BIN, and writes the results
\`\`\`

## What is compared

- **Sealhand:** the functions the site uses, with hashing and the encrypted file details.
- **hat.sh:** its own encryption script at commit \`${versions.hat ?? ''}\`, driven as its page does. It always works with a password, so its times include preparing one. We removed the fixed half-second waits in its code.
- **Built-in AES-GCM:** the browser's own encryption in 1 MiB pieces. It is no file format, and shows what a browser could reach.
- **age program:** the official tool with the same keys and the same files as Sealhand, outside the browser. Includes starting the program.

Each run uses a new worker, so nothing is warmed up. Methods take turns, except at 1 GB, where each has its runs in a row while its memory is watched. Files hold random bytes and are read from disk. The result is thrown away, so neither saving nor the network counts. "95% within" is the nearest measured run, which is the slowest one when there are fewer than 20.

## Seal

${times('encrypt', main)}

## Open

${times('decrypt', main)}

## Other browsers

### Seal

${times('encrypt', (engine) => !main(engine))}

### Open

${times('decrypt', (engine) => !main(engine))}

## Password

Slow on purpose: it makes guessing expensive. Sealhand uses Argon2id with 64 MiB and 3 passes, hat.sh with 64 MiB and 2.

${times('password', () => true)}

## Memory

The most that all processes of the browser used on top of an open page, looking every 25 ms. A shorter peak can be missed. A new browser for each run.

${table(
  ['Where', 'Method', 'Work', 'Size', 'Median', 'Highest', 'Runs'],
  memory.map(({ engine, method, operation, megabytes, peakBytes }) => [
    nameOf(engine),
    nameOf(method),
    operation === 'encrypt' ? 'Seal' : 'Open',
    `${megabytes} MB`,
    `${(percentile(peakBytes, 0.5) / 1e6).toFixed(0)} MB`,
    `${(Math.max(...peakBytes) / 1e6).toFixed(0)} MB`,
    peakBytes.length,
  ]),
)}

## What this does not show

- Phones, other computers, or real Safari. WebKit here is a test build on Linux.
- Sending and receiving, which usually takes longer than encrypting.
- Hosted services. Timing them would mostly compare networks.
`;

await writeFile(
  target,
  await format(text, { ...(await resolveConfig(target)), parser: 'markdown' }),
);
