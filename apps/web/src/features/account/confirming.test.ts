import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  forgetConfirming,
  missedKey,
  parseEmailLink,
  readConfirming,
  saveConfirming,
} from './confirming';

const HOUR = 60 * 60_000;
const ana = 'ana@gmail.com';

function useStorage(broken = false): Map<string, string> {
  const kept = new Map<string, string>();
  const guard = (): void => {
    if (broken) throw new Error('blocked');
  };
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (guard(), kept.get(key) ?? null),
    setItem: (key: string, value: string) => (guard(), kept.set(key, value)),
    removeItem: (key: string) => (guard(), kept.delete(key)),
  });
  return kept;
}

beforeEach(() => {
  vi.useFakeTimers();
  useStorage();
});
afterEach(() => {
  forgetConfirming();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps what was typed while the step changes, but not for another address', () => {
  saveConfirming({ email: ana });
  saveConfirming({ email: ana, first: 'Ana', country: 'PK' });
  const { sentAt, ...rest } = saveConfirming({ email: ana, step: 'confirmed' });
  expect(sentAt).toBe(Date.now());
  expect(rest).toEqual({ email: ana, step: 'confirmed', first: 'Ana', country: 'PK' });
  saveConfirming({ email: 'ben@gmail.com' });
  expect(readConfirming()).toEqual({ email: 'ben@gmail.com', step: 'code', sentAt: Date.now() });
});

it('forgets after a day, and removes it', () => {
  const kept = useStorage();
  saveConfirming({ email: ana });
  vi.advanceTimersByTime(23 * HOUR);
  expect(readConfirming()?.email).toBe(ana);
  vi.advanceTimersByTime(2 * HOUR);
  expect(readConfirming()).toBeNull();
  expect(kept.size).toBe(0);
});

it('ignores anything that is not ours', () => {
  const kept = useStorage();
  for (const text of [
    '{',
    'null',
    '3',
    '{"email":1}',
    `{"email":"${ana}","sentAt":0,"step":"in"}`,
  ]) {
    kept.set('confirming', text);
    expect(readConfirming()).toBeNull();
  }
});

it('works without storage until the page is closed', () => {
  useStorage(true);
  saveConfirming({ email: ana, step: 'created' });
  expect(missedKey(ana)).toBe(true);
  expect(missedKey('ben@gmail.com')).toBe(false);
});

it('reads the button of the email, also for an address with a plus', () => {
  expect(parseEmailLink('#code=12345678&email=Ana%2bwork%40gmail.com')).toEqual({
    email: 'ana+work@gmail.com',
    code: '12345678',
  });
  for (const hash of ['', '#', '#code=1234&email=a@b.co', '#code=12345678', '#email=a@b.co']) {
    expect(parseEmailLink(hash)).toBeNull();
  }
});
