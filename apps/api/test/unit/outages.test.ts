import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supabaseIdentity } from '../../src/identity.ts';
import { supabaseStore } from '../../src/storage.ts';

const URL = 'https://supabase.test';
const identity = () => supabaseIdentity(URL, 'key', null, () => undefined);
const store = supabaseStore(URL, 'key');

/** A service that accepts the request and then says nothing. */
const hang = (_input: unknown, init?: RequestInit): Promise<Response> =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(init.signal?.reason as Error);
    });
  });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('storage that never answers', () => {
  it.each([
    ['reading', () => store.get('a/0')],
    ['deleting', () => store.delete(['a/0'])],
  ])('is given up on while %s', async (_name, work) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(hang);
    const outcome = expect(work()).rejects.toMatchObject({ code: 'unavailable' });
    await vi.advanceTimersByTimeAsync(15_000);
    await outcome;
  });

  it('does not cut off a slow reader once it has answered', async () => {
    let signal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      signal = init?.signal;
      return Promise.resolve(new Response('part'));
    });
    await store.get('a/0');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signal?.aborted).toBe(false);
  });
});

describe('saving a new password', () => {
  it('is tried again, because the new keys are already saved', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('down', { status: 502 }))
      .mockRejectedValueOnce(new Error('reset'))
      .mockResolvedValueOnce(Response.json({}));
    const saved = identity().setPassword('user', 'secret');
    await vi.runAllTimersAsync();
    await saved;
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('gives up after three tries', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('down', { status: 502 })));
    const outcome = expect(identity().setPassword('user', 'secret')).rejects.toMatchObject({
      code: 'unavailable',
    });
    await vi.runAllTimersAsync();
    await outcome;
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

it('a sign-in service that is down is not reported as a wrong password', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(new Response('<html>', { status: 503 })),
  );
  await expect(identity().checkPassword('a@example.com', 'secret')).rejects.toMatchObject({
    code: 'unavailable',
  });
});

describe('the secret key', () => {
  it('is sent only as "apikey", since Supabase accepts nothing but tokens elsewhere', async () => {
    const sent: Headers[] = [];
    const user = { id: '7b0c5b0e-3a52-4a55-9f0e-0d6a4f1f8a11' };
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers));
      return Promise.resolve(Response.json({ access_token: 'of-the-visitor', user }));
    });
    await store.get('a/0');
    await store.delete(['a/0']);
    const person = await identity().checkPassword('a@b.co', 'secret');
    person?.close();
    expect(sent.map((headers) => headers.get('apikey'))).toEqual(['key', 'key', 'key', 'key']);
    const tokens = sent.map((headers) => headers.get('authorization'));
    expect(tokens).toEqual([null, null, null, 'Bearer of-the-visitor']);
  });
});
