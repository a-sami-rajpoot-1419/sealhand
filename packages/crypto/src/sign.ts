import { ed25519 } from '@noble/curves/ed25519.js';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { argon2id } from 'hash-wasm';
import { type Bytes, frame, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { deriveKey } from './kdf.ts';

export interface SigningKey {
  readonly seed: Bytes;
  readonly publicKey: Bytes;
}

export function signingKeyFrom(seed: Bytes): SigningKey {
  return { seed, publicKey: new Uint8Array(ed25519.getPublicKey(seed)) };
}

export function generateSigningKey(): SigningKey {
  return signingKeyFrom(new Uint8Array(ed25519.utils.randomSecretKey()));
}

export type Purpose = 'payment' | 'receipt';

/** The purpose is signed too, so a receipt can never be replayed as payment details. */
const message = (purpose: Purpose, payload: Bytes): Bytes =>
  frame(utf8(`sealhand/v1/sign/${purpose}`), payload);

export function sign(key: SigningKey, purpose: Purpose, payload: Bytes): Bytes {
  return new Uint8Array(ed25519.sign(message(purpose, payload), key.seed));
}

export function verify(publicKey: Bytes, purpose: Purpose, payload: Bytes, signature: Bytes): void {
  let valid = false;
  try {
    valid = ed25519.verify(signature, message(purpose, payload), publicKey, { zip215: false });
  } catch {
    // Malformed keys and signatures are simply invalid.
  }
  if (!valid) throw new CryptoError('bad_signature', 'The signature does not match');
}

/**
 * The key that signs "this was opened". It comes from the file key, so only someone who could
 * decrypt can produce it; the server never can.
 */
export async function receiptKey(identity: string): Promise<SigningKey> {
  return signingKeyFrom(await deriveKey(utf8(identity), 'receipt/sign'));
}

const WORDS = 6;

/**
 * Six words (66 bits) both sides read aloud to confirm signed details. The slow hash means a
 * forger who wants different details with the same words pays Argon2id for every attempt.
 */
export async function confirmationWords(publicKey: Bytes, payload: Bytes): Promise<string[]> {
  const hash = await argon2id({
    password: frame(publicKey, payload),
    salt: utf8('sealhand/v1/words'),
    memorySize: 65536,
    iterations: 3,
    parallelism: 1,
    hashLength: 32,
    outputType: 'binary',
  });
  let bits = 0n;
  for (const byte of hash) bits = (bits << 8n) | BigInt(byte);
  return Array.from({ length: WORDS }, (_, i) => {
    const index = Number((bits >> BigInt(256 - 11 * (i + 1))) & 2047n);
    const word = wordlist[index];
    if (word === undefined) throw new CryptoError('invalid_input', 'Word list is incomplete');
    return word;
  });
}
