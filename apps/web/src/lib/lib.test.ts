import { expect, it, vi } from 'vitest';
import { passwordProblem } from '@/features/account/password-rules';
import { WorkerError } from './crypto-client';
import { explain } from './explain';
import { safeFileName } from './file-name';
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
  expect(formatSize(bytes)).toBe(text.replace(/ (?=[KMG]B)/, '\u00a0'));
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

it.each([
  ['report.pdf', 'report.pdf'],
  ['../../etc/passwd', '_.._etc_passwd'],
  ['C:\\temp\\a.txt', 'C__temp_a.txt'],
  ['invoice\u202efdp.exe', 'invoicefdp.exe'],
  ['a\u0000b\nc.txt', 'abc.txt'],
  ['...', 'file'],
  ['Straße 你好.txt', 'Straße 你好.txt'],
])('makes the file name %j safe', (name, safe) => {
  expect(safeFileName(name)).toBe(safe);
});

it.each([
  ['short', false],
  ['aaaaaaaaaaaaaaaa', false],
  ['samira.k-loves-tea', false],
  ['copper lantern orbit', true],
])('judges the password %j', (password, accepted) => {
  expect(passwordProblem(password, 'samira.k@example.com') === null).toBe(accepted);
});

it('blames the connection when code cannot be loaded offline, but not a wrong password', () => {
  vi.stubGlobal('navigator', { onLine: false });
  try {
    expect(explain(new WorkerError('worker'))).toMatch(/^You are offline/);
    expect(explain(new TypeError('Failed to fetch module'))).toMatch(/^You are offline/);
    expect(explain(new WorkerError('wrong_key'))).toMatch(/password/);
  } finally {
    vi.unstubAllGlobals();
  }
});
