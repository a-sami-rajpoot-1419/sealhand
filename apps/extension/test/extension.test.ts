import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifest } from '../manifest.ts';
import { zip } from '../scripts/zip.ts';
import { type Handoff, isCut } from '../src/handoff.ts';
import { readLink } from '../src/read-link.ts';

const SITE = 'https://site.example';
const ID = 'A'.repeat(22);
const KEY = 'A'.repeat(43);

describe('reading a pasted link', () => {
  it('takes our own links, also with spaces around them', () => {
    const share = { kind: 'share', id: ID, secret: KEY };
    expect(readLink(` ${SITE}/s/${ID}#${KEY}\n`, SITE)).toEqual(share);
  });

  it.each([
    ['', 'other'],
    ['not a link', 'other'],
    [`http://site.example/s/${ID}#${KEY}`, 'other'],
    [`https://site.example.evil.example/s/${ID}#${KEY}`, 'other'],
    [`https://site.example@evil.example/s/${ID}#${KEY}`, 'other'],
    [`${SITE}:444/s/${ID}#${KEY}`, 'other'],
    [`${SITE}/account#${KEY}`, 'other'],
    [`${SITE}/to/${ID}#${KEY}`, 'inbox'],
    [`${SITE}/s/${ID}`, 'incomplete'],
    [`${SITE}/s/${ID}/more#${KEY}`, 'incomplete'],
    [`${SITE}/s/${ID}#${KEY}A`, 'incomplete'],
    [`${SITE}/s/%2e%2e%2faccount#${KEY}`, 'incomplete'],
  ])('refuses %s', (text, kind) => {
    expect(readLink(text, SITE)).toEqual({ kind });
  });
});

it('a selection may only be cut short in Firefox', () => {
  const text = (length: number) => ({ kind: 'text', text: 'x'.repeat(length) }) as const;
  expect(isCut(text(16_384), 'firefox')).toBe(true);
  expect(isCut(text(16_383), 'firefox')).toBe(false);
  expect(isCut(text(100_000), 'chromium')).toBe(false);
  const long: Handoff = { kind: 'link', link: 'x'.repeat(20_000) };
  expect(isCut(long, 'firefox')).toBe(false);
  expect(isCut('lost', 'firefox')).toBe(false);
  expect(isCut(null, 'firefox')).toBe(false);
});

describe('the manifest', () => {
  it.each(['chromium', 'firefox'] as const)('of %s asks for no more than it needs', (browser) => {
    const content = manifest(browser, SITE, '1.2.3');
    expect(content).toMatchObject({
      manifest_version: 3,
      permissions: ['contextMenus', 'storage'],
      host_permissions: ['https://site.example/*'],
    });
    for (const never of [
      'content_scripts',
      'externally_connectable',
      'optional_host_permissions',
      'optional_permissions',
      'web_accessible_resources',
    ]) {
      expect(content).not.toHaveProperty(never);
    }
    const policy = JSON.stringify(content);
    expect(policy).toContain(`connect-src ${SITE};`);
    expect(policy).not.toMatch(/unsafe-inline|'unsafe-eval'/);
  });
});

it('a zip can be opened by other programs, and is the same every time', () => {
  const files = [
    { name: 'a.txt', bytes: Buffer.from('hello') },
    { name: 'deep/ünï.bin', bytes: Buffer.from([0, 1, 2, 255]) },
    { name: 'empty', bytes: Buffer.alloc(0) },
  ];
  const made = zip(files);
  expect(zip(files).equals(made)).toBe(true);
  const path = join(mkdtempSync(join(tmpdir(), 'zip-')), 'test.zip');
  writeFileSync(path, made);
  const read =
    'import sys, zipfile, json\n' +
    'z = zipfile.ZipFile(sys.argv[1])\n' +
    'print(json.dumps([z.testzip(), {i.filename: list(z.read(i)) for i in z.infolist()}]))';
  const result = execFileSync('python3', ['-I', '-c', read, path], { encoding: 'utf8' });
  expect(JSON.parse(result)).toEqual([
    null,
    { 'a.txt': [...Buffer.from('hello')], 'deep/ünï.bin': [0, 1, 2, 255], empty: [] },
  ]);
});
