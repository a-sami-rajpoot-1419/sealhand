import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyPage, mayReload, PageLoadError } from './load-page.ts';

const Page = (): null => null;

beforeEach(() => {
  vi.useFakeTimers();
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the code of a page', () => {
  it('is asked for again when the connection drops', async () => {
    const load = vi
      .fn<() => Promise<{ Page: typeof Page }>>()
      .mockRejectedValueOnce(new TypeError('reset'))
      .mockRejectedValueOnce(new TypeError('reset'))
      .mockResolvedValue({ Page });
    const page = lazyPage(load, 'Page')();
    await vi.runAllTimersAsync();
    expect(await page).toEqual({ Component: Page });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('is given up on after four tries', async () => {
    const load = vi.fn(() => Promise.reject<{ Page: typeof Page }>(new TypeError('reset')));
    const outcome = expect(lazyPage(load, 'Page')()).rejects.toBeInstanceOf(PageLoadError);
    await vi.runAllTimersAsync();
    await outcome;
    expect(load).toHaveBeenCalledTimes(4);
  });
});

it('reloads by itself once a minute at most, and never for a mistake in a page', () => {
  const error = new PageLoadError('gone');
  expect(mayReload(new TypeError('a mistake'), 1_000_000)).toBe(false);
  expect(mayReload(error, 1_000_000)).toBe(true);
  expect(mayReload(error, 1_059_000)).toBe(false);
  expect(mayReload(error, 1_061_000)).toBe(true);
});
