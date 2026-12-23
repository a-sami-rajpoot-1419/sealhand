/** Proves files can be opened without Sealhand, using the official age command-line tool. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createLink,
  decryptBytes,
  decryptMetadata,
  encryptFile,
  type KeyPair,
  linkKeys,
  lockWithPassword,
  openLink,
  unlockWithPassword,
} from '../src/index.ts';
import { bigRandom, collect, streamOf } from '../test/helpers.ts';

const age = process.env.AGE_BIN;
if (!age) throw new Error('Set AGE_BIN to the official age binary, version 1.3 or later');

let dir: string;
let keys: KeyPair;
let keyFile: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sealhand-interop-'));
  const link = await createLink();
  const { wrapKey } = await linkKeys(link.secret);
  keys = await openLink(link.shareId, wrapKey, link.sealedIdentity);
  keyFile = join(dir, 'key.txt');
  writeFileSync(keyFile, `${keys.identity}\n`, { mode: 0o600 });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (...args: string[]): void => {
  execFileSync(age, args, { stdio: ['ignore', 'pipe', 'pipe'] });
};

describe.each([0, 1, 65535, 65536, 65537, 5_000_000])('%i bytes', (size) => {
  it('age opens our file and its details', async () => {
    const plain = bigRandom(size);
    const info = { name: 'invoice.pdf', type: 'application/pdf' };
    const file = await encryptFile(streamOf(plain), info, keys.recipient);
    const [input, output] = [join(dir, 'ours.age'), join(dir, 'ours.out')];
    writeFileSync(input, await collect(file.stream));
    run('-d', '-i', keyFile, '-o', output, input);
    expect(readFileSync(output).equals(plain)).toBe(true);

    writeFileSync(input, await file.metadata);
    run('-d', '-i', keyFile, '-o', output, input);
    const details: unknown = JSON.parse(readFileSync(output, 'utf8'));
    expect(details).toEqual(await decryptMetadata(await file.metadata, keys.identity));
  });

  it('we open a file made by age', async () => {
    const plain = bigRandom(size);
    const [input, output] = [join(dir, 'theirs.in'), join(dir, 'theirs.age')];
    writeFileSync(input, plain);
    run('-r', keys.recipient, '-o', output, input);
    const opened = await decryptBytes(new Uint8Array(readFileSync(output)), keys.identity);
    expect(Buffer.from(opened).equals(plain)).toBe(true);
  });
});

describe('files locked with a password', () => {
  const password = 'plum kettle river';
  // The official tool only reads a password from a terminal, or through this plugin it ships with.
  const runWithPassword = (...args: string[]): void => {
    const PATH = `${dirname(age)}:${process.env.PATH ?? ''}`;
    execFileSync(age, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH, AGE_PASSPHRASE: password },
    });
  };

  it('open in either direction', async () => {
    const plain = bigRandom(200_000);
    const [ours, theirs, output] = ['p.ours', 'p.theirs', 'p.out'].map((n) => join(dir, n));
    if (!ours || !theirs || !output) throw new Error('unreachable');
    writeFileSync(ours, await collect(await lockWithPassword(streamOf(plain), password)));
    runWithPassword('-d', '-j', 'batchpass', '-o', output, ours);
    expect(readFileSync(output).equals(plain)).toBe(true);

    runWithPassword('-e', '-j', 'batchpass', '-o', theirs, output);
    const opened = await unlockWithPassword(streamOf(readFileSync(theirs)), password);
    expect(Buffer.from(await collect(opened)).equals(plain)).toBe(true);
  });
});
