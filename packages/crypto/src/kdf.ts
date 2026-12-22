import { argon2id } from 'hash-wasm';
import { type Bytes, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';

export interface PasswordParams {
  /** Memory in KiB. */
  readonly memory: number;
  readonly iterations: number;
  readonly parallelism: number;
}

/** Above the OWASP minimum of 19 MiB and 2 iterations. */
export const PASSWORD_PARAMS: PasswordParams = { memory: 65536, iterations: 3, parallelism: 1 };

export const SALT_BYTES = 16;

/**
 * Bounds on parameters that arrive from the server: the floor stops a hostile server asking
 * for a cheap hash it could crack, the ceiling stops it from exhausting the device.
 */
function assertSafeParams({ memory, iterations, parallelism }: PasswordParams): void {
  const ok =
    Number.isInteger(memory) &&
    Number.isInteger(iterations) &&
    memory >= PASSWORD_PARAMS.memory &&
    memory <= 1024 * 1024 &&
    iterations >= PASSWORD_PARAMS.iterations &&
    iterations <= 16 &&
    parallelism === 1;
  if (!ok) throw new CryptoError('invalid_input', 'Unsafe password hashing parameters');
}

export async function hashPassword(
  password: string,
  salt: Bytes,
  params: PasswordParams = PASSWORD_PARAMS,
): Promise<Bytes> {
  assertSafeParams(params);
  if (password.length === 0) throw new CryptoError('invalid_input', 'Password is empty');
  if (salt.length !== SALT_BYTES) throw new CryptoError('invalid_input', 'Wrong salt length');
  const hash = await argon2id({
    // The same password typed on different keyboards can differ in bytes without this.
    password: utf8(password.normalize('NFKC')),
    salt,
    memorySize: params.memory,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: 32,
    outputType: 'binary',
  });
  return new Uint8Array(hash);
}

/** HKDF-SHA256. `purpose` separates keys, so one derived value reveals nothing about another. */
export async function deriveKey(secret: Bytes, purpose: string, length = 32): Promise<Bytes> {
  return hkdfSha256(secret, new Uint8Array(0), utf8(`sealhand/v1/${purpose}`), length);
}

export async function hkdfSha256(
  secret: Bytes,
  salt: Bytes,
  info: Bytes,
  length: number,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}
