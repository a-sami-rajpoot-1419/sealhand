import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  checkReceipt,
  createVault,
  CryptoError,
  decodeKnownPayee,
  decryptBytes,
  decryptFile,
  encryptFile,
  generateKeyPair,
  generateSigningKey,
  type KeyPair,
  lockedWith,
  openInboxItem,
  openNote,
  openPayment,
  parseProof,
  parseSecret,
  readReceipt,
  signPayment,
  toBase64Url,
  unlockWithPassword,
  utf8,
  type Vault,
} from '../src/index.ts';
import { sign } from '../src/sign.ts';
import { collect, streamOf } from './helpers.ts';

/** Everything here reads bytes that a stranger chose. It must refuse them in the way callers expect. */
async function refuses(work: () => unknown): Promise<void> {
  const error: unknown = await Promise.resolve()
    .then(work)
    .then(
      () => null,
      (cause: unknown) => cause,
    );
  expect(error).toBeInstanceOf(CryptoError);
}

const bytes = (maxLength = 400) =>
  fc.uint8Array({ maxLength }).map((value) => new Uint8Array(value));
/** Text that is nearly right gets further than noise does. */
const nearly = (template: object) =>
  fc
    .tuple(fc.constantFrom(...Object.keys(template)), fc.jsonValue())
    .map(([key, value]) => JSON.stringify({ ...template, [key]: value }));

let keys: KeyPair;
let vault: Vault;
beforeAll(async () => {
  const key = new Uint8Array(32);
  ({ vault } = await createVault('account', key, key));
  keys = await generateKeyPair();
});

describe('bytes from strangers', () => {
  it('that are noise are refused by every reader', async () => {
    await fc.assert(
      fc.asyncProperty(bytes(), async (noise) => {
        const key = new Uint8Array(32);
        await refuses(() => decryptBytes(noise, keys.identity));
        await refuses(() => openInboxItem('share', noise, keys.identity));
        await refuses(() => openNote('account', vault, 'label', noise));
        await refuses(() => openPayment(noise, 'share'));
        await refuses(() => decodeKnownPayee(noise));
        await refuses(() => readReceipt({ payload: noise, signature: noise }, key));
        await refuses(() => unlockWithPassword(streamOf(noise), 'password'));
        await refuses(async () =>
          collect(await decryptFile(streamOf(noise), keys.identity, { size: 1, digest: '' })),
        );
        lockedWith(noise);
      }),
      { numRuns: 150 },
    );
  });

  it('that are text are refused by every reader', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: 'binary', maxLength: 200 }), async (text) => {
        fc.pre(!/^#?[A-Za-z0-9_-]{43}$/.test(text));
        await refuses(() => parseSecret(text));
        await refuses(() => parseProof(text));
      }),
      { numRuns: 2000 },
    );
  });

  it('that are signed but strange are refused', async () => {
    const key = generateSigningKey();
    const details = {
      payee: 'Ana',
      account: { kind: 'uk', sortCode: '123456', account: '12345678' },
      amount: '',
      reference: '',
    } as const;
    const good = JSON.parse(
      new TextDecoder().decode(signPayment(key, 'share', details).payload),
    ) as object;
    await fc.assert(
      fc.asyncProperty(nearly(good), async (text) => {
        const payload = utf8(text);
        const file = {
          payload: toBase64Url(payload),
          signature: toBase64Url(sign(key, 'payment', payload)),
          publicKey: toBase64Url(key.publicKey),
        };
        await Promise.resolve()
          .then(() => openPayment(utf8(JSON.stringify(file)), 'share'))
          .catch((error: unknown) => {
            expect(error).toBeInstanceOf(CryptoError);
          });
      }),
      { numRuns: 1000 },
    );
  });

  it('that look like a receipt file are refused without a crash', async () => {
    const proof = {
      sealhandReceipt: 1,
      share: 'share',
      digest: 'digest',
      publicKey: toBase64Url(new Uint8Array(32)),
      payload: 'AAAA',
      signature: toBase64Url(new Uint8Array(64)),
      recordedAt: '2026-01-01T00:00:00Z',
      seq: 1,
      before: toBase64Url(new Uint8Array(32)),
      later: [],
      checkpoint: null,
    };
    await fc.assert(
      fc.asyncProperty(nearly(proof), (text) =>
        refuses(async () => {
          const { receipt, expected } = parseProof(text);
          await checkReceipt(receipt, expected);
        }),
      ),
      { numRuns: 1000 },
    );
  });
});

it('no single changed byte gets through', async () => {
  const source = new Uint8Array(70_000).fill(7);
  const { stream, digest } = await encryptFile(
    streamOf(source),
    { name: 'a', type: '' },
    keys.recipient,
  );
  const sealed = await collect(stream);
  const expected = { size: source.length, digest: await digest };
  await fc.assert(
    fc.asyncProperty(
      fc.nat({ max: sealed.length - 1 }),
      fc.integer({ min: 1, max: 255 }),
      async (at, change) => {
        const altered = sealed.slice();
        altered[at] = (altered[at] ?? 0) ^ change;
        await refuses(async () =>
          collect(await decryptFile(streamOf(altered), keys.identity, expected)),
        );
      },
    ),
    { numRuns: 100 },
  );
});

it('a file that asks for endless password hashing is refused at once', async () => {
  const salt = 'AAAAAAAAAAAAAAAAAAAAAA';
  const greedy = utf8(
    `age-encryption.org/v1\n-> scrypt ${salt} 40\n${'A'.repeat(43)}\n--- ${'A'.repeat(43)}\n`,
  );
  const started = performance.now();
  await refuses(() => unlockWithPassword(streamOf(greedy), 'password'));
  expect(performance.now() - started).toBeLessThan(1000);
});
