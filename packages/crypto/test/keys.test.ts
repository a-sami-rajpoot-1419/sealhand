import { createPublicKey, verify as nodeVerify } from 'node:crypto';
import { argon2id } from 'hash-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Bytes, frame, utf8 } from '../src/bytes.ts';
import {
  confirmationWords,
  createLink,
  createVault,
  formatLink,
  generateRecoveryKey,
  generateSigningKey,
  linkKeys,
  newSalt,
  openLink,
  openNote,
  openVault,
  parseSecret,
  passwordKeys,
  randomBytes,
  receiptKey,
  recoveryKeys,
  rewrapVault,
  sealNote,
  sign,
  verify,
} from '../src/index.ts';
import { hashPassword, hkdfSha256 } from '../src/kdf.ts';
import { open, seal } from '../src/wrap.ts';

const hex = (text: string): Bytes => new Uint8Array(Buffer.from(text, 'hex'));
const flip = (bytes: Bytes, at: number): Bytes => {
  const copy = bytes.slice();
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
};

describe('published test vectors', () => {
  it('HKDF-SHA256, RFC 5869 case 1', async () => {
    const okm = await hkdfSha256(
      hex('0b'.repeat(22)),
      hex('000102030405060708090a0b0c'),
      hex('f0f1f2f3f4f5f6f7f8f9'),
      42,
    );
    expect(Buffer.from(okm).toString('hex')).toBe(
      '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
    );
  });

  it('Argon2id, reference implementation', async () => {
    const hash = await argon2id({
      password: 'password',
      salt: 'somesalt',
      memorySize: 65536,
      iterations: 2,
      parallelism: 1,
      hashLength: 32,
    });
    expect(hash).toBe('09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7');
  });
});

describe('password hashing', () => {
  const salt = newSalt();
  it.each([
    { memory: 1024, iterations: 3, parallelism: 1 },
    { memory: 65536, iterations: 1, parallelism: 1 },
    { memory: 8 * 1024 * 1024, iterations: 3, parallelism: 1 },
  ])('refuses unsafe parameters from a server: %o', async (params) => {
    await expect(hashPassword('pw', salt, params)).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });

  it('treats composed and decomposed accents as the same password', async () => {
    expect(await hashPassword('caf\u00e9', salt)).toEqual(await hashPassword('cafe\u0301', salt));
  });
});

describe('sealed values', () => {
  const key = randomBytes(32);
  it('opens only with the right key, context and bytes', async () => {
    const sealed = await seal(key, utf8('secret'), 'a');
    expect(await open(key, sealed, 'a')).toEqual(utf8('secret'));
    await expect(open(key, sealed, 'b')).rejects.toMatchObject({ code: 'wrong_key' });
    await expect(open(randomBytes(32), sealed, 'a')).rejects.toThrow();
    for (let i = 0; i < sealed.length; i++) {
      await expect(open(key, flip(sealed, i), 'a')).rejects.toThrow();
    }
  });
});

describe('links', () => {
  it('opens with the secret alone when there is no password', async () => {
    const link = await createLink();
    const url = new URL(formatLink('https://sealhand.test', link.shareId, link.secret));
    const secret = parseSecret(url.hash);
    const { wrapKey, ...tokens } = await linkKeys(secret);
    expect(await openLink(link.shareId, wrapKey, link.sealedIdentity)).toEqual(link.keys);
    expect(tokens).toEqual(link.tokens);
    expect(url.pathname + url.search).not.toContain(url.hash.slice(1));
  });

  it('needs both the link and the password', async () => {
    const password = { password: 'correct horse', salt: newSalt() };
    const link = await createLink(password);
    const { shareId, secret, sealedIdentity } = link;
    const openWith = async (...args: Parameters<typeof linkKeys>) =>
      openLink(shareId, (await linkKeys(...args)).wrapKey, sealedIdentity);
    const wrong = { ...password, password: 'wrong' };
    expect(await openWith(secret, password)).toEqual(link.keys);
    await expect(openWith(secret)).rejects.toThrow();
    await expect(openWith(secret, wrong)).rejects.toThrow();
    await expect(openWith(randomBytes(32), password)).rejects.toThrow();
    const guess = await linkKeys(secret, wrong);
    expect(guess.linkToken).toBe(link.tokens.linkToken);
    expect(guess.accessToken).not.toBe(link.tokens.accessToken);
  });

  it('does not open under another share id', async () => {
    const [a, b] = await Promise.all([createLink(), createLink()]);
    const { wrapKey } = await linkKeys(a.secret);
    await expect(openLink(b.shareId, wrapKey, a.sealedIdentity)).rejects.toThrow();
    expect(await openLink(a.shareId, wrapKey, a.sealedIdentity)).toEqual(a.keys);
  });

  it.each(['', '#', '#abc', '#!!!', `#${'A'.repeat(44)}`])(
    'rejects the broken fragment %j',
    (fragment) => {
      expect(() => parseSecret(fragment)).toThrow(/incomplete/);
    },
  );
});

describe('accounts', () => {
  const id = 'acct-1';
  const salt = newSalt();
  let recovery: string;
  let created: Awaited<ReturnType<typeof createVault>>;
  beforeAll(async () => {
    recovery = await generateRecoveryKey();
    const [pw, rec] = await Promise.all([passwordKeys('hunter22', salt), recoveryKeys(recovery)]);
    created = await createVault(id, pw.wrapKey, rec.wrapKey);
  });

  it('opens with the password or the recovery key', async () => {
    const { wrapKey, authSecret } = await passwordKeys('hunter22', salt);
    expect(await openVault(id, created.sealed, 'password', wrapKey)).toEqual(created.vault);
    expect(authSecret).not.toContain('hunter22');
    const typed = recovery.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o');
    const rec = await recoveryKeys(typed);
    expect(await openVault(id, created.sealed, 'recovery', rec.wrapKey)).toEqual(created.vault);
  });

  it('stays shut for a wrong password, another account or the login value', async () => {
    const good = await passwordKeys('hunter22', salt);
    const bad = await passwordKeys('hunter23', salt);
    await expect(openVault(id, created.sealed, 'password', bad.wrapKey)).rejects.toThrow();
    await expect(openVault('acct-2', created.sealed, 'password', good.wrapKey)).rejects.toThrow();
    const login = new Uint8Array(Buffer.from(good.authSecret, 'base64url'));
    await expect(openVault(id, created.sealed, 'password', login)).rejects.toThrow();
  });

  it('changes password without changing keys', async () => {
    const next = await passwordKeys('new password', newSalt());
    const byPassword = await rewrapVault(id, created.vault, 'password', next.wrapKey);
    const sealed = { ...created.sealed, byPassword };
    expect(await openVault(id, sealed, 'password', next.wrapKey)).toEqual(created.vault);
  });

  it('catches every single-character typo in a recovery key', async () => {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const clean = recovery.replaceAll('-', '');
    for (let i = 0; i < clean.length; i++) {
      const other = alphabet[(alphabet.indexOf(clean.charAt(i)) + 1) % 32] ?? '';
      const typo = clean.slice(0, i) + other + clean.slice(i + 1);
      await expect(recoveryKeys(typo)).rejects.toMatchObject({ code: 'invalid_input' });
    }
  });

  it('keeps notes bound to their own entry', async () => {
    const sealed = await sealNote(id, created.vault, 'x', utf8('for Dana'));
    expect(await openNote(id, created.vault, 'x', sealed)).toEqual(utf8('for Dana'));
    await expect(openNote(id, created.vault, 'y', sealed)).rejects.toThrow();
  });
});

describe('signatures', () => {
  const key = generateSigningKey();
  const payload = utf8('{"iban":"GB33BUKB20201555555555"}');

  it('verifies with an independent implementation', () => {
    const signature = sign(key, 'payment', payload);
    const spki = Buffer.concat([hex('302a300506032b6570032100'), key.publicKey]);
    const publicKey = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    const message = frame(utf8('sealhand/v1/sign/payment'), payload);
    expect(nodeVerify(null, message, publicKey, signature)).toBe(true);
  });

  it('rejects altered details, keys, signatures and purposes', () => {
    const signature = sign(key, 'payment', payload);
    const check = (pk: Bytes, p: Bytes, s: Bytes) => () => {
      verify(pk, 'payment', p, s);
    };
    expect(check(key.publicKey, payload, signature)).not.toThrow();
    expect(check(key.publicKey, flip(payload, 9), signature)).toThrow(/signature/);
    expect(check(generateSigningKey().publicKey, payload, signature)).toThrow(/signature/);
    expect(check(key.publicKey, payload, flip(signature, 5))).toThrow(/signature/);
    expect(check(key.publicKey, payload, new Uint8Array(3))).toThrow(/signature/);
    expect(() => {
      verify(key.publicKey, 'receipt', payload, signature);
    }).toThrow(/signature/);
  });

  it('gives both sides the same six words, and different ones for any change', async () => {
    const words = await confirmationWords(key.publicKey, payload);
    expect(words).toHaveLength(6);
    expect(await confirmationWords(key.publicKey, payload)).toEqual(words);
    expect(await confirmationWords(key.publicKey, flip(payload, 9))).not.toEqual(words);
    expect(await confirmationWords(generateSigningKey().publicKey, payload)).not.toEqual(words);
  });

  it('derives the receipt key from the file key', async () => {
    const link = await createLink();
    const a = await receiptKey(link.keys.identity);
    const b = await receiptKey(link.keys.identity);
    expect(a).toEqual(b);
    const other = await createLink();
    expect(await receiptKey(other.keys.identity)).not.toEqual(a);
  });
});
