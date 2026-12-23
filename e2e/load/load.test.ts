/**
 * Puts the real Worker, database and storage under pressure on this machine. The numbers show how
 * the parts behave together. They say nothing about Cloudflare's speed.
 */
import { randomBytes } from 'node:crypto';
import { errorBody } from '@sealhand/shared';
import { inject, expect, it } from 'vitest';

const text = (bytes: number): string => randomBytes(bytes).toString('base64url');
let visitor = Math.floor(Math.random() * 2 ** 22);
const newAddress = (): string => {
  visitor++;
  return `10.${(visitor >> 16) & 255}.${(visitor >> 8) & 255}.${visitor & 255}`;
};

interface Ask {
  json?: unknown;
  body?: Buffer<ArrayBuffer>;
  token?: string;
  address?: string;
}

async function ask(method: string, path: string, options: Ask = {}): Promise<Response> {
  const { json, body, token, address = newAddress() } = options;
  return fetch(inject('api') + path, {
    method,
    headers: {
      origin: 'http://localhost:5173',
      'cf-connecting-ip': address,
      ...(token && { authorization: `Bearer ${token}` }),
      ...(json !== undefined && { 'content-type': 'application/json' }),
    },
    body: json === undefined ? (body ?? null) : JSON.stringify(json),
  });
}

async function ok(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`${response.url}: ${response.status} ${await response.text()}`);
  return response;
}

async function send(bytes: Buffer<ArrayBuffer>, maxOpens?: number) {
  const link = { id: text(16), linkToken: text(32), accessToken: text(32) };
  const token = text(32);
  const address = newAddress();
  await ok(
    await ask('POST', '/shares', {
      address,
      json: {
        ...link,
        manageToken: token,
        sealedIdentity: text(106),
        size: bytes.length,
        ageSeconds: 300,
        ...(maxOpens && { maxOpens }),
      },
    }),
  );
  await ok(await ask('PUT', `/shares/${link.id}/parts/0`, { address, token, body: bytes }));
  const json = { sealedMetadata: text(100) };
  await ok(await ask('POST', `/shares/${link.id}/complete`, { address, token, json }));
  return { ...link, stop: async () => ok(await ask('DELETE', `/shares/${link.id}`, { token })) };
}

/** Keeps `width` jobs running until the time is up, and reports how long each took. */
async function pressure(width: number, ms: number, job: () => Promise<void>): Promise<number[]> {
  const times: number[] = [];
  const end = performance.now() + ms;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (performance.now() < end) {
        const started = performance.now();
        await job();
        times.push(performance.now() - started);
      }
    }),
  );
  return times.sort((a, b) => a - b);
}

function report(name: string, times: number[], ms: number): void {
  const at = (share: number): string => (times[Math.floor(times.length * share)] ?? 0).toFixed(0);
  process.stdout.write(
    `${name}: ${times.length} done, ${((times.length * 1000) / ms).toFixed(0)}/s, ` +
      `median ${at(0.5)} ms, p95 ${at(0.95)} ms, slowest ${at(0.9999)} ms\n`,
  );
}

it('40 visitors looking at links at once', async () => {
  const file = await send(randomBytes(1000));
  const times = await pressure(40, 10_000, async () => {
    await ok(await ask('POST', `/shares/${file.id}/peek`, { json: { linkToken: file.linkToken } }));
  });
  report('Look at a link', times, 10_000);
  await file.stop();
});

it('15 people sending and receiving at once, with every byte intact', async () => {
  const times = await pressure(15, 12_000, async () => {
    const bytes = randomBytes(200_000);
    const { id, linkToken, accessToken, stop } = await send(bytes, 1);
    const address = newAddress();
    const json = { linkToken, accessToken };
    const opened = (await (
      await ok(await ask('POST', `/shares/${id}/open`, { address, json }))
    ).json()) as { grantToken: string };
    const part = await ok(
      await ask('GET', `/shares/${id}/parts/0`, { address, token: opened.grantToken }),
    );
    expect(Buffer.from(await part.arrayBuffer()).equals(bytes)).toBe(true);
    await stop();
  });
  report('Send and receive 200 KB', times, 12_000);
});

it('60 people opening one single-use link at the same moment', async () => {
  const { id, linkToken, accessToken, stop } = await send(randomBytes(1000), 1);
  const json = { linkToken, accessToken };
  const answers = await Promise.all(
    Array.from(
      { length: 60 },
      async () => (await ask('POST', `/shares/${id}/open`, { json })).status,
    ),
  );
  expect(answers.filter((status) => status === 200)).toHaveLength(1);
  expect(answers.filter((status) => status === 410)).toHaveLength(59);
  await stop();
});

it('one network flooding us does not slow down anyone else much', async () => {
  const file = await send(randomBytes(1000));
  const json = { linkToken: file.linkToken };
  const peek = (address?: string) =>
    ask('POST', `/shares/${file.id}/peek`, address ? { json, address } : { json });
  const attacker = newAddress();
  const refused = { count: 0 };
  const [, others] = await Promise.all([
    pressure(30, 8000, async () => {
      const response = await peek(attacker);
      if (response.ok) return;
      expect(errorBody.parse(await response.json()).error.code).toBe('rate_limited');
      refused.count++;
    }),
    pressure(2, 8000, async () => {
      await ok(await peek());
    }),
  ]);
  report('Look at a link during a flood', others, 8000);
  process.stdout.write(`Refused from the flooding network: ${refused.count}\n`);
  expect(refused.count).toBeGreaterThan(100);
  expect(others[Math.floor(others.length * 0.95)]).toBeLessThan(2000);
  await file.stop();
});
