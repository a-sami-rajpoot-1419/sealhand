import { expect, it } from 'vitest';
import { formatDeadline, formatSize } from './format';
import { BRAND_SEED, drawSeal } from './seal';

it.each([
  [0, '0 bytes'],
  [999, '999 bytes'],
  [1, '1 byte'],
  [1536, '1.5 KB'],
  [26_214_400, '25 MB'],
  [27_000_000, '25.7 MB'],
])('formats %i bytes as %s', (bytes, text) => {
  expect(formatSize(bytes)).toBe(text);
});

it.each([
  [1, '1 minute'],
  [60, '60 minutes'],
  [1440, '24 hours'],
  [10_080, '7 days'],
])('describes a deadline %i minutes away as %s', (minutes, text) => {
  expect(formatDeadline(new Date(minutes * 60_000).toISOString(), 0)).toBe(text);
});

it('draws the same seal for the same file and a different one after any change', () => {
  const other = BRAND_SEED.slice();
  other[0] = 41;
  expect(drawSeal(BRAND_SEED)).toEqual(drawSeal(BRAND_SEED.slice()));
  expect(drawSeal(other)).not.toEqual(drawSeal(BRAND_SEED));
});
