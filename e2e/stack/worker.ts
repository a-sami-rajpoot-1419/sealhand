import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';
import { setting } from './settings.ts';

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
      project.provide('api', url);
      return stop;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await stop();
  throw new Error(`The Worker did not start:\n${output}`);
}

async function isUp(url: string): Promise<boolean> {
  return fetch(`${url}/health`).then(
    (response) => response.ok,
    () => false,
  );
}

/** A freshly started Supabase sends its default email until it has loaded ours. */
async function emailIsReady(): Promise<void> {
  const inbox = new URL('/api/v1/messages', setting('MAILPIT_URL'));
  const otp = new URL('/auth/v1/otp', setting('SUPABASE_URL'));
  for (let attempt = 0; attempt < 30; attempt++) {
    await fetch(otp, {
      method: 'POST',
      headers: { apikey: setting('SUPABASE_SECRET_KEY'), 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${randomUUID()}@ready.test`, create_user: true }),
    });
    const { messages } = (await (await fetch(inbox)).json()) as { messages: { Snippet: string }[] };
    if (/\b\d{8}\b/.test(messages[0]?.Snippet ?? '')) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Supabase never sent an email with a code. Check supabase/templates');
}
