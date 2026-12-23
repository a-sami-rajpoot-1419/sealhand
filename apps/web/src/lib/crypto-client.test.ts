import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runCrypto } from './crypto-client';

let frozen = false;
const terminate = vi.fn();

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  terminate = terminate;
  postMessage(message: unknown): void {
    if (message === 'ping' && !frozen) this.onmessage?.({ data: { kind: 'alive' } });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  terminate.mockClear();
});

const start = (signal: AbortSignal) => {
  const failed = vi.fn();
  runCrypto('linkKeys', { secret: new Uint8Array(32) }, { signal }).catch(failed);
  return failed;
};

it('waits as long as it takes while the worker answers', async () => {
  frozen = false;
  const controller = new AbortController();
  const failed = start(controller.signal);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(failed).not.toHaveBeenCalled();
  controller.abort();
});

it('gives up on a frozen worker and stops it', async () => {
  frozen = true;
  const failed = start(new AbortController().signal);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(failed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ code: 'stalled' }));
  expect(terminate).toHaveBeenCalledOnce();
});
