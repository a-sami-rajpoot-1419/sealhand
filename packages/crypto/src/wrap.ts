import { type Bytes, concat, randomBytes, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';

const VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

async function aesKey(key: Bytes, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', key, 'AES-GCM', false, [usage]);
}

/**
 * Seals a small secret with AES-256-GCM as `version || nonce || ciphertext`.
 * `context` is authenticated, so a sealed value cannot be moved to another place and still open.
 */
export async function seal(key: Bytes, plaintext: Bytes, context: string): Promise<Bytes> {
  const iv = randomBytes(NONCE_BYTES);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(context) },
    await aesKey(key, 'encrypt'),
    plaintext,
  );
  return concat(new Uint8Array([VERSION]), iv, new Uint8Array(ciphertext));
}

export async function open(key: Bytes, sealed: Bytes, context: string): Promise<Bytes> {
  if (sealed.length < 1 + NONCE_BYTES + TAG_BYTES || sealed[0] !== VERSION) {
    throw new CryptoError('corrupt', 'Unrecognised sealed value');
  }
  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: sealed.subarray(1, 1 + NONCE_BYTES),
        additionalData: utf8(context),
      },
      await aesKey(key, 'decrypt'),
      sealed.subarray(1 + NONCE_BYTES),
    );
    return new Uint8Array(plaintext);
  } catch (cause) {
    throw new CryptoError('wrong_key', 'Could not open with this key', { cause });
  }
}
