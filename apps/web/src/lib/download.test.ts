import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchOver } from './download';

/** Answers each check as the test decides: true, false, or null for no answer. */
function helper(answer: () => boolean | null) {
  return {
    postMessage(_message: unknown, [port]: [MessagePort]) {
      const running = answer();
      if (running !== null) port.onmessage?.(new MessageEvent('message', { data: running }));
    },
  } as unknown as ServiceWorker;
}

beforeEach(() => {
  vi.useFakeTimers();
  // Delivers straight to the other side, so that only the fake clock decides the order.
  vi.stubGlobal(
    'MessageChannel',
    class {
      port1 = { onmessage: null, close: () => undefined };
      port2 = this.port1;
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps a download whose helper is slow to answer', () => {
  const lost = vi.fn();
  let checks = 0;
  // Silent for three checks out of four, as on a very busy device.
  watchOver(
    helper(() => (checks++ % 4 === 3 ? true : null)),
    'id',
    lost,
  );
  vi.advanceTimersByTime(120_000);
  expect(lost).not.toHaveBeenCalled();
});

it('reports at once a helper that was restarted without the download', () => {
  const lost = vi.fn();
  watchOver(
    helper(() => false),
    'id',
    lost,
  );
  vi.advanceTimersByTime(2000);
  expect(lost).toHaveBeenCalledOnce();
});

it('reports a helper that never answers, once', () => {
  const lost = vi.fn();
  watchOver(
    helper(() => null),
    'id',
    lost,
  );
  vi.advanceTimersByTime(60_000);
  expect(lost).toHaveBeenCalledOnce();
});
