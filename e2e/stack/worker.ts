import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';
import { emailIsReady } from './mail.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    api: string;
  }
}

const PORT = 8799;

/** Runs the real Worker against the local Supabase for the length of the test run. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const url = `http://127.0.0.1:${PORT}/api`;
  if (await isUp(url)) throw new Error(`Port ${PORT} is already in use`);
  const child = spawn('pnpm', ['exec', 'wrangler', 'dev', '--port', String(PORT)], {
    cwd: fileURLToPath(new URL('../../apps/api', import.meta.url)),
    stdio: ['ignore', 'pipe', 'pipe'],
    // Its own process group, so stopping it also stops the runtime it starts.
    detached: true,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => (output += chunk.toString()));
  }
  const stop = async (): Promise<void> => {
    if (child.exitCode !== null || !child.pid) return;
    const exited = once(child, 'exit');
    process.kill(-child.pid, 'SIGTERM');
    await exited;
  };
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await isUp(url)) {
      await emailIsReady();
      await cleanUp(`http://127.0.0.1:${PORT}`);
      project.provide('api', url);
      return stop;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await stop();
  throw new Error(`The Worker did not start:\n${output}`);
}

/** Runs the scheduled job, which nothing triggers locally. Without it, old tests fill the storage. */
export async function cleanUp(origin: string): Promise<void> {
  // Each run handles a small batch, to stay within the limits of the free plan.
  for (let run = 0; run < 12; run++) {
    const response = await fetch(`${origin}/cdn-cgi/local/scheduled`);
    if (!response.ok) throw new Error(`The cleanup job failed: ${response.status}`);
  }
}

async function isUp(url: string): Promise<boolean> {
  return fetch(`${url}/health`).then(
    (response) => response.ok,
    () => false,
  );
}
