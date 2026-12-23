import { Decrypter, Encrypter } from 'age-encryption';
import { CryptoError } from './errors.ts';

/**
 * Files locked with only a password, in the standard age format, so any age tool can open them.
 * The password goes through scrypt with age's default cost. Unlike a shared file, the name and
 * type are not stored inside.
 */
const HEADER = 'age-encryption.org/v1\n-> ';

export async function lockWithPassword(
  source: ReadableStream<Uint8Array>,
  password: string,
): Promise<ReadableStream<Uint8Array>> {
  if (password.length === 0) throw new CryptoError('invalid_input', 'Password is empty');
  const encrypter = new Encrypter();
  encrypter.setPassphrase(password.normalize('NFKC'));
  return encrypter.encrypt(source);
}

export type LockedWith = 'password' | 'key' | 'not_age';

/** Tells from the first bytes whether a password can open the file. */
export function lockedWith(start: Uint8Array): LockedWith {
  const text = new TextDecoder().decode(start);
  if (!text.startsWith(HEADER)) return 'not_age';
  return text.startsWith('scrypt ', HEADER.length) ? 'password' : 'key';
}

/** Bytes `lockedWith` needs to decide. */
export const LOCK_HEADER_BYTES = 64;

/**
 * Streams the plaintext. A cut or altered file may only be noticed part way through, so whatever
 * was already saved must be thrown away if the stream errors.
 */
export async function unlockWithPassword(
  source: ReadableStream<Uint8Array>,
  password: string,
): Promise<ReadableStream<Uint8Array>> {
  const decrypter = new Decrypter();
  decrypter.addPassphrase(password.normalize('NFKC'));
  // Files made by other tools use the password exactly as typed.
  if (password.normalize('NFKC') !== password) decrypter.addPassphrase(password);
  let plain: ReadableStream<Uint8Array>;
  try {
    plain = await decrypter.decrypt(source);
  } catch (cause) {
    throw new CryptoError('wrong_key', 'Could not unlock with this password', { cause });
  }
  const reader = plain.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (cause) {
        controller.error(new CryptoError('corrupt', 'File is damaged or was altered', { cause }));
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
}
