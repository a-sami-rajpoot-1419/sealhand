import { generateX25519Identity, identityToRecipient } from 'age-encryption';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Bytes,
  decryptFile,
  decryptMetadata,
  encryptFile,
  generateKeyPair,
  type KeyPair,
  readFile,
} from '../src/index.ts';
import { bigRandom, collect, streamOf } from './helpers.ts';

const CHUNK = 65536;
const info = { name: 'résumé 📄.pdf', type: 'application/pdf' };
let keys: KeyPair;
beforeAll(async () => {
  keys = await generateKeyPair();
});

async function encrypted(plain: Bytes, recipient = keys.recipient) {
  const file = await encryptFile(streamOf(plain), info, recipient);
  const bytes = await collect(file.stream);
  return { bytes, metadata: await file.metadata };
}

async function decrypted(bytes: Bytes, metadata: Bytes, identity = keys.identity) {
  const details = await decryptMetadata(metadata, identity);
  return collect(await decryptFile(streamOf(bytes), identity, details));
}

describe('files', () => {
  it.each([0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 2 * CHUNK, 5 * CHUNK + 7])(
    'round-trips %i bytes',
    async (size) => {
      const plain = bigRandom(size);
      const { bytes, metadata } = await encrypted(plain);
      expect(await decrypted(bytes, metadata)).toEqual(plain);
      expect(await decryptMetadata(metadata, keys.identity)).toMatchObject({ ...info, size });
    },
  );

  it('does not reveal the name or type', async () => {
    const { bytes, metadata } = await encrypted(bigRandom(10));
    const visible = Buffer.concat([bytes, metadata]).toString('latin1');
    expect(visible).not.toContain('.pdf');
    expect(visible).not.toContain('application');
  });

  it('never encrypts the same content the same way twice', async () => {
    const plain = bigRandom(100);
    const [a, b] = await Promise.all([encrypted(plain), encrypted(plain)]);
    expect(a.bytes).not.toEqual(b.bytes);
  });

  it('refuses a classical-only key, so files cannot be downgraded', async () => {
    const classical = await identityToRecipient(await generateX25519Identity());
    await expect(encryptFile(streamOf(bigRandom(1)), info, classical)).rejects.toThrow(
      /post-quantum/,
    );
  });

  it('rejects a bad name before encrypting', async () => {
    await expect(
      encryptFile(streamOf(bigRandom(1)), { name: '', type: '' }, keys.recipient),
    ).rejects.toThrow();
  });
});

describe('damaged or hostile files', () => {
  let bytes: Bytes, metadata: Bytes;
  beforeAll(async () => {
    ({ bytes, metadata } = await encrypted(bigRandom(3 * CHUNK + 100)));
  });

  it('fails when a bit is flipped anywhere', async () => {
    // Every header byte region, then points across each content chunk and its tag.
    const headerEnd = bytes.length - (3 * CHUNK + 100 + 4 * 16);
    const spots = [
      ...Array.from({ length: 40 }, (_, i) => Math.floor((i * headerEnd) / 40)),
      ...Array.from(
        { length: 24 },
        (_, i) => headerEnd + Math.floor((i * (bytes.length - headerEnd)) / 24),
      ),
      bytes.length - 1,
    ];
    for (const at of spots) {
      const bad = bytes.slice();
      bad[at] = (bad[at] ?? 0) ^ 1;
      await expect(decrypted(bad, metadata), `byte ${at}`).rejects.toThrow();
    }
  });

  it.each([1, 16, 17, 116, CHUNK, CHUNK + 16, 2 * (CHUNK + 16) + 116])(
    'fails when %i bytes are cut from the end',
    async (cut) => {
      await expect(decrypted(bytes.slice(0, -cut), metadata)).rejects.toThrow();
    },
  );

  it('fails when bytes are added', async () => {
    const longer = new Uint8Array([...bytes, 0]);
    await expect(decrypted(longer, metadata)).rejects.toThrow();
  });

  it('fails when two chunks are swapped', async () => {
    const start = bytes.length - (3 * CHUNK + 100 + 4 * 16);
    const size = CHUNK + 16;
    const bad = bytes.slice();
    bad.set(bytes.slice(start + size, start + 2 * size), start);
    bad.set(bytes.slice(start, start + size), start + size);
    await expect(decrypted(bad, metadata)).rejects.toThrow();
  });

  it('fails when another valid file for the same key is substituted', async () => {
    const other = await encrypted(bigRandom(3 * CHUNK + 100));
    await expect(decrypted(other.bytes, metadata)).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('reports the wrong key as such', async () => {
    const stranger = await generateKeyPair();
    await expect(decryptMetadata(metadata, stranger.identity)).rejects.toMatchObject({
      code: 'wrong_key',
    });
  });

  it('passes on a source read error instead of finishing early', async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bigRandom(10));
      },
      pull(controller) {
        controller.error(new Error('disk gone'));
      },
    });
    const file = await encryptFile(broken, info, keys.recipient);
    await expect(collect(file.stream)).rejects.toThrow();
    await expect(file.metadata).rejects.toThrow();
  });
});

describe('readFile', () => {
  it('gives every byte once, at every edge of a piece', async () => {
    const piece = 1024 * 1024;
    for (const size of [0, 1, piece - 1, piece, piece + 1, 2 * piece]) {
      const bytes = bigRandom(size);
      const seen: number[] = [];
      const read = await collect(readFile(new Blob([bytes]), (total) => seen.push(total)));
      expect(Buffer.from(read).equals(Buffer.from(bytes)), `${size} bytes`).toBe(true);
      expect(seen.at(-1)).toBe(size);
    }
  });

  it('reads nothing before it is asked to', async () => {
    let read = 0;
    const file = new Blob([bigRandom(5 * 1024 * 1024)]);
    const reader = readFile(file, (total) => (read = total)).getReader();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(read).toBe(0);
    await reader.read();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(read).toBe(1024 * 1024);
  });
});
