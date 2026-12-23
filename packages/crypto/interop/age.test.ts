/** Proves files can be opened without Sealhand, using the official age command-line tool. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createLink,
  decryptBytes,
  decryptMetadata,
  encryptFile,
  type KeyPair,
  openLink,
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
  keys = await openLink(link.shareId, link.secret, link.sealedIdentity);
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
