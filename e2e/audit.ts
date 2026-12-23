/**
 * Runs Google's Lighthouse on the finished public pages, as a phone on a slow connection.
 * Lighthouse brings many packages, so it is not installed with the project. Set LIGHTHOUSE_BIN to a
 * copy of version 13, then run: pnpm test:audit
 */
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { z } from 'zod';

const PORT = 8796;
const DEBUG_PORT = 9333;
const MINIMUM = 95;
const RUNS = 3;
// One of each kind: the home page, an article and a tool.
const PAGES = ['/', '/help/encryption', '/lock'];
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'] as const;
const score = z.object({ score: z.number().nullable() });
const report = z.object({
  categories: z.record(z.string(), score),
  audits: z.record(
    z.string(),
    score.extend({
      id: z.string(),
      title: z.string(),
      scoreDisplayMode: z.string(),
      displayValue: z.string().optional(),
      numericValue: z.number().optional(),
    }),
  ),
});
type Report = z.infer<typeof report>;

const lighthouse = process.env.LIGHTHOUSE_BIN;
if (!lighthouse) throw new Error('Set LIGHTHOUSE_BIN to the lighthouse program');

async function run(path: string): Promise<Report> {
  const { stdout } = await promisify(execFile)(
    lighthouse ?? '',
    [
      origin + path,
      `--port=${DEBUG_PORT}`,
      `--only-categories=${CATEGORIES.join()}`,
      '--output=json',
      '--quiet',
      '--no-enable-error-reporting',
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return report.parse(JSON.parse(stdout));
}

const origin = `http://localhost:${PORT}`;

const server = spawn(
  'pnpm',
  ['exec', 'wrangler', 'dev', '--port', String(PORT), '--var', `APP_ORIGIN:${origin}`],
  { cwd: new URL('../apps/api', import.meta.url), stdio: 'ignore', detached: true },
);
const say = (text: string): boolean => process.stdout.write(`${text}\n`);

async function ready(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const up = await fetch(`${origin}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('The site did not start');
}

const middle = (values: number[]): number =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

try {
  await ready();
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${DEBUG_PORT}`] });
  say(['page'.padEnd(22), ...CATEGORIES, 'largest paint', 'layout shift', 'blocked'].join('  '));
  for (const path of PAGES) {
    const results: Report[] = [];
    for (let i = 0; i < RUNS; i++) results.push(await run(path));
    const scores = CATEGORIES.map((id) =>
      Math.round(middle(results.map(({ categories }) => (categories[id]?.score ?? 0) * 100))),
    );
    const measured = (id: string): number =>
      middle(results.map(({ audits }) => audits[id]?.numericValue ?? 0));
    const figures = [
      `${(measured('largest-contentful-paint') / 1000).toFixed(1)} s`,
      measured('cumulative-layout-shift').toFixed(3),
      `${measured('total-blocking-time').toFixed(0)} ms`,
    ];
    say([path.padEnd(22), ...scores, ...figures].join('  '));
    if (scores.some((value) => value < MINIMUM)) process.exitCode = 1;
    const failed = Object.values(results[0]?.audits ?? {}).filter(
      (audit) =>
        audit.score !== null && audit.score < 0.9 && audit.scoreDisplayMode !== 'informative',
    );
    for (const { id, title, displayValue } of failed)
      say(`    ${id}: ${title} ${displayValue ?? ''}`);
  }
  await browser.close();
} finally {
  if (server.pid) process.kill(-server.pid, 'SIGTERM');
}
