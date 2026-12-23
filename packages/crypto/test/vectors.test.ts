/**
 * Recomputes every derived value with Node's own crypto, straight from docs/crypto-spec.md, and
 * compares it with frozen outputs. A failure here means existing links or accounts would break.
 */
import { argon2Sync, hkdfSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  type Bytes,
  confirmationWords,
  linkKeys,
  passwordKeys,
  receiptKey,
  recoveryKeys,
  signingKeyFrom,
  utf8,
} from '../src/index.ts';

const b64 = (bytes: Uint8Array | ArrayBuffer): string =>
  Buffer.from(bytes as Uint8Array).toString('base64url');
const hkdf = (secret: Uint8Array, purpose: string, length = 32): Uint8Array =>
  new Uint8Array(hkdfSync('sha256', secret, '', `sealhand/v1/${purpose}`, length));
const argon2 = (message: Uint8Array, nonce: Uint8Array): Uint8Array =>
  argon2Sync('argon2id', {
    message,
    nonce,
    memory: 65536,
    passes: 3,
    parallelism: 1,
    tagLength: 32,
  });

const secret: Bytes = new Uint8Array(32).fill(7);
const salt: Bytes = new Uint8Array(16).fill(9);
const password = 'correct horse battery staple';

describe('frozen v1 vectors', () => {
  it('link without a password', async () => {
    const { wrapKey, ...tokens } = await linkKeys(secret);
    expect(b64(wrapKey)).toBe(b64(hkdf(secret, 'link/wrap')));
    expect(tokens).toEqual({
      linkToken: b64(hkdf(secret, 'link/holder')),
      accessToken: b64(hkdf(secret, 'link/access')),
    });
    expect([tokens.linkToken, tokens.accessToken]).toMatchInlineSnapshot(`
      [
        "aloc4zXqk6YBgjPv6fet3FDvfScaxKPPqnAPM-zjtok",
        "QIKiLZq_4HTKTQ8fOAqQJIV3W9zOX7Av3kahC6ZUouA",
      ]
    `);
  });

  it('link with a password', async () => {
    const { wrapKey, ...tokens } = await linkKeys(secret, { password, salt });
    const root = Buffer.concat([secret, argon2(utf8(password), salt)]);
    expect(b64(wrapKey)).toBe(b64(hkdf(root, 'link/wrap')));
    expect(tokens).toEqual({
      linkToken: b64(hkdf(secret, 'link/holder')),
      accessToken: b64(hkdf(root, 'link/access')),
    });
    expect(tokens.accessToken).toMatchInlineSnapshot(
      `"0uApg-iURq-4lv2NgJoBK-j7S069GIh9ymWI6byxB90"`,
    );
  });

  it('account password', async () => {
    const keys = await passwordKeys(password, salt);
    const master = argon2(utf8(password), salt);
    expect(keys.authSecret).toBe(b64(hkdf(master, 'account/auth')));
    expect(b64(keys.wrapKey)).toBe(b64(hkdf(master, 'account/wrap')));
    expect(keys.authSecret).toMatchInlineSnapshot(`"PgvaiEhHPMwac6utzIq1ztbhmxZMSEchArr4VzkFPHE"`);
  });

  it('recovery key', async () => {
    const zeros = new Uint8Array(20);
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    let bits = '';
    for (const byte of hkdf(zeros, 'recovery/checksum', 5))
      bits += byte.toString(2).padStart(8, '0');
    const check = bits.replace(/.{5}/g, (five) => alphabet.charAt(parseInt(five, 2)));
    const keys = await recoveryKeys('0'.repeat(32) + check);
    expect(keys.recoveryToken).toBe(b64(hkdf(zeros, 'recovery/auth')));
    expect(b64(keys.wrapKey)).toBe(b64(hkdf(zeros, 'recovery/wrap')));
    expect(check).toMatchInlineSnapshot(`"5BAXT3NH"`);
  });

  it('receipt signing key', async () => {
    const identity = 'AGE-SECRET-KEY-PQ-1EXAMPLE';
    const { seed, publicKey } = await receiptKey(identity);
    expect(b64(seed)).toBe(b64(hkdf(utf8(identity), 'receipt/sign')));
    expect(b64(publicKey)).toMatchInlineSnapshot(`"1yyc3u0hvMben6ArcHxkEhezMqATkL9JanJTXkcsVpA"`);
  });

  it('confirmation words', async () => {
    const words = await confirmationWords(signingKeyFrom(secret).publicKey, utf8('payload'));
    expect(words.join(' ')).toMatchInlineSnapshot(`"library lava language chief enlist burst"`);
  });
});
