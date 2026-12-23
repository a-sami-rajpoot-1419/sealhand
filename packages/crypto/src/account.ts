import { base32crockford } from '@scure/base';
import { type Bytes, fromUtf8, randomBytes, toBase64Url } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { generateKeyPair, identityBytes, type KeyPair, keyPairFrom } from './file.ts';
import { deriveKey, hashPassword, type PasswordParams } from './kdf.ts';
import { generateSigningKey, type SigningKey, signingKeyFrom } from './sign.ts';
import { open, seal } from './wrap.ts';

const RECOVERY_BYTES = 20;
const CHECKSUM_BYTES = 5;

/** Values the server stores. None of them can open the vault without a password or recovery key. */
export interface SealedVault {
  readonly byPassword: Bytes;
  readonly byRecovery: Bytes;
  readonly identity: Bytes;
  readonly signingKey: Bytes;
}

export interface Vault {
  readonly key: Bytes;
  readonly keys: KeyPair;
  readonly signing: SigningKey;
}

export interface PasswordKeys {
  /** Sent to the server in place of the password. */
  readonly authSecret: string;
  readonly wrapKey: Bytes;
}

export async function passwordKeys(
  password: string,
  salt: Bytes,
  params?: PasswordParams,
): Promise<PasswordKeys> {
  const master = await hashPassword(password, salt, params);
  const [auth, wrapKey] = await Promise.all([
    deriveKey(master, 'account/auth'),
    deriveKey(master, 'account/wrap'),
  ]);
  return { authSecret: toBase64Url(auth), wrapKey };
}

async function checksum(bytes: Bytes): Promise<Bytes> {
  return deriveKey(bytes, 'recovery/checksum', CHECKSUM_BYTES);
}

export async function generateRecoveryKey(): Promise<string> {
  const bytes = randomBytes(RECOVERY_BYTES);
  const text = base32crockford.encode(bytes) + base32crockford.encode(await checksum(bytes));
  return text.match(/.{4}/g)?.join('-') ?? text;
}

/** Tolerates spaces, case and the look-alikes O/0 and I/L/1. The checksum catches typos. */
async function parseRecoveryKey(text: string): Promise<Bytes> {
  const clean = text.replace(/[\s-]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  try {
    const bytes = new Uint8Array(base32crockford.decode(clean.slice(0, 32)));
    if (clean.length === 40 && clean.slice(32) === base32crockford.encode(await checksum(bytes))) {
      return bytes;
    }
  } catch {
    // Invalid characters: reported below, without echoing the value.
  }
  throw new CryptoError('invalid_input', 'That recovery key has a typo or is incomplete');
}

export interface RecoveryKeys {
  /** Proves to the server that the caller holds the recovery key. */
  readonly recoveryToken: string;
  readonly wrapKey: Bytes;
}

export async function recoveryKeys(recoveryKey: string): Promise<RecoveryKeys> {
  const bytes = await parseRecoveryKey(recoveryKey);
  const [token, wrapKey] = await Promise.all([
    deriveKey(bytes, 'recovery/auth'),
    deriveKey(bytes, 'recovery/wrap'),
  ]);
  return { recoveryToken: toBase64Url(token), wrapKey };
}

const context = (accountId: string, slot: string): string =>
  `sealhand/v1/account/${accountId}/${slot}`;

/** `accountId` is chosen by the client at sign-up, so sealed values are bound to one account. */
export async function createVault(
  accountId: string,
  passwordWrapKey: Bytes,
  recoveryWrapKey: Bytes,
): Promise<{ vault: Vault; sealed: SealedVault }> {
  const vault: Vault = {
    key: randomBytes(32),
    keys: await generateKeyPair(),
    signing: generateSigningKey(),
  };
  const [byPassword, byRecovery, identity, signingKey] = await Promise.all([
    seal(passwordWrapKey, vault.key, context(accountId, 'vault/password')),
    seal(recoveryWrapKey, vault.key, context(accountId, 'vault/recovery')),
    seal(vault.key, identityBytes(vault.keys.identity), context(accountId, 'identity')),
    seal(vault.key, vault.signing.seed, context(accountId, 'signing')),
  ]);
  return { vault, sealed: { byPassword, byRecovery, identity, signingKey } };
}

export async function openVault(
  accountId: string,
  sealed: SealedVault,
  by: 'password' | 'recovery',
  wrapKey: Bytes,
): Promise<Vault> {
  const box = by === 'password' ? sealed.byPassword : sealed.byRecovery;
  const key = await open(wrapKey, box, context(accountId, `vault/${by}`));
  const [identity, seed] = await Promise.all([
    open(key, sealed.identity, context(accountId, 'identity')),
    open(key, sealed.signingKey, context(accountId, 'signing')),
  ]);
  return { key, keys: await keyPairFrom(fromUtf8(identity)), signing: signingKeyFrom(seed) };
}

/** Re-seals the vault key for a new password or recovery key. Files stay as they are. */
export async function rewrapVault(
  accountId: string,
  vault: Vault,
  by: 'password' | 'recovery',
  wrapKey: Bytes,
): Promise<Bytes> {
  return seal(wrapKey, vault.key, context(accountId, `vault/${by}`));
}

/** Seals a private note, such as a file's label in the owner's history. */
export async function sealNote(
  accountId: string,
  vault: Vault,
  id: string,
  note: Bytes,
): Promise<Bytes> {
  return seal(vault.key, note, context(accountId, `note/${id}`));
}

export async function openNote(
  accountId: string,
  vault: Vault,
  id: string,
  sealed: Bytes,
): Promise<Bytes> {
  return open(vault.key, sealed, context(accountId, `note/${id}`));
}
