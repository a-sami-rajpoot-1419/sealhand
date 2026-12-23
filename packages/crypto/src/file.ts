import { Decrypter, Encrypter, generateHybridIdentity, identityToRecipient } from 'age-encryption';
import { createSHA256 } from 'hash-wasm';
import { z } from './zod-config.ts';
import { type Bytes, fromUtf8, toBase64Url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';

const IDENTITY_PREFIX = 'AGE-SECRET-KEY-PQ-1';
const RECIPIENT_PREFIX = 'age1pq1';

/** A post-quantum hybrid (ML-KEM-768 + X25519) key pair in the standard age encoding. */
export interface KeyPair {
  readonly identity: string;
  readonly recipient: string;
}

export async function generateKeyPair(): Promise<KeyPair> {
  return keyPairFrom(await generateHybridIdentity());
}

export async function keyPairFrom(identity: string): Promise<KeyPair> {
  assertIdentity(identity);
  return { identity, recipient: await identityToRecipient(identity) };
}

function assertIdentity(identity: string): void {
  if (!identity.startsWith(IDENTITY_PREFIX)) {
    throw new CryptoError('invalid_input', 'Not a post-quantum identity');
  }
}

/** Only hybrid recipients are accepted, so nothing can downgrade a file to a classical key. */
export function encrypterFor(recipient: string): Encrypter {
  if (!recipient.startsWith(RECIPIENT_PREFIX)) {
    throw new CryptoError('invalid_input', 'Not a post-quantum recipient');
  }
  const encrypter = new Encrypter();
  encrypter.addRecipient(recipient);
  return encrypter;
}

function decrypterFor(identity: string): Decrypter {
  assertIdentity(identity);
  const decrypter = new Decrypter();
  decrypter.addIdentity(identity);
  return decrypter;
}

const metadataSchema = z.object({
  v: z.literal(1),
  name: z.string().min(1).max(255),
  type: z.string().max(255),
  size: z.number().int().nonnegative(),
  /** SHA-256 of the encrypted file, tying this metadata to exactly one ciphertext. */
  digest: z.string().length(43),
});

export type FileMetadata = z.infer<typeof metadataSchema>;
export type FileInfo = Pick<FileMetadata, 'name' | 'type'>;

export interface EncryptedFile {
  /** A standard age file. */
  readonly stream: ReadableStream<Uint8Array>;
  /** Resolves once `stream` is fully read. Encrypted name, type, size and digest. */
  readonly metadata: Promise<Bytes>;
  readonly digest: Promise<string>;
}

const READ_BYTES = 1024 * 1024;

/**
 * Reads a file piece by piece, each only when it is needed. Some browsers, WebKit among them, let
 * `Blob.stream()` run ahead and fill the memory with a large file.
 */
export function readFile(
  file: Blob,
  onRead: (total: number) => void = () => undefined,
): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const piece = new Uint8Array(await file.slice(at, at + READ_BYTES).arrayBuffer());
        at += piece.length;
        if (piece.length > 0) controller.enqueue(piece);
        onRead(at);
        if (at >= file.size) controller.close();
      },
    },
    { highWaterMark: 0 },
  );
}

interface Tally {
  stream: ReadableStream<Uint8Array>;
  result: Promise<{ size: number; digest: string }>;
}

/** Passes bytes through while counting and hashing them. */
async function tally(source: ReadableStream<Uint8Array>): Promise<Tally> {
  const hasher = await createSHA256();
  const done = Promise.withResolvers<{ size: number; digest: string }>();
  // The caller may only care about the stream; an unread result must not crash the page.
  done.promise.catch(() => undefined);
  let size = 0;
  const reader = source.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done: ended, value } = await reader.read();
        if (ended) {
          done.resolve({ size, digest: toBase64Url(hasher.digest('binary')) });
          controller.close();
          return;
        }
        hasher.update(value);
        size += value.length;
        controller.enqueue(value);
      } catch (error) {
        done.reject(error);
        controller.error(error);
      }
    },
    async cancel(reason) {
      done.reject(new CryptoError('corrupt', 'Stream was cancelled'));
      await reader.cancel(reason);
    },
  });
  return { stream, result: done.promise };
}

export async function encryptFile(
  source: ReadableStream<Uint8Array>,
  info: FileInfo,
  recipient: string,
): Promise<EncryptedFile> {
  // Refuse a bad name before any bytes are encrypted, not after a long upload.
  metadataSchema.pick({ name: true, type: true }).parse(info);
  const plain = await tally(source);
  const cipher = await tally(await encrypterFor(recipient).encrypt(plain.stream));
  const metadata = (async () => {
    const [{ size }, { digest }] = await Promise.all([plain.result, cipher.result]);
    const record: FileMetadata = { v: 1, name: info.name, type: info.type, size, digest };
    return new Uint8Array(await encrypterFor(recipient).encrypt(JSON.stringify(record)));
  })();
  const digest = cipher.result.then((result) => result.digest);
  // A failure always reaches the caller through `stream`; these may never be awaited.
  metadata.catch(() => undefined);
  digest.catch(() => undefined);
  return { stream: cipher.stream, metadata, digest };
}

export async function decryptMetadata(encrypted: Bytes, identity: string): Promise<FileMetadata> {
  const plaintext = await decryptBytes(encrypted, identity);
  try {
    return metadataSchema.parse(JSON.parse(fromUtf8(plaintext)));
  } catch (cause) {
    throw new CryptoError('corrupt', 'File details are not readable', { cause });
  }
}

export async function encryptBytes(plaintext: Bytes, recipient: string): Promise<Bytes> {
  return new Uint8Array(await encrypterFor(recipient).encrypt(plaintext));
}

export async function decryptBytes(encrypted: Bytes, identity: string): Promise<Bytes> {
  try {
    return new Uint8Array(await decrypterFor(identity).decrypt(encrypted));
  } catch (cause) {
    if (cause instanceof CryptoError) throw cause;
    throw new CryptoError('wrong_key', 'Could not decrypt with this key', { cause });
  }
}

/**
 * Streams the plaintext. Each chunk is authenticated before it is emitted, but a truncated or
 * swapped file is only detected at the end: callers must discard everything if the stream errors.
 */
export async function decryptFile(
  encrypted: ReadableStream<Uint8Array>,
  identity: string,
  expected: Pick<FileMetadata, 'size' | 'digest'>,
): Promise<ReadableStream<Uint8Array>> {
  const cipher = await tally(encrypted);
  let plain: ReadableStream<Uint8Array>;
  try {
    plain = await decrypterFor(identity).decrypt(cipher.stream);
  } catch (cause) {
    if (cause instanceof CryptoError) throw cause;
    throw new CryptoError('wrong_key', 'Could not decrypt with this key', { cause });
  }
  const reader = plain.getReader();
  let size = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (!done) {
          size += value.length;
          controller.enqueue(value);
          return;
        }
        const { digest } = await cipher.result;
        if (size !== expected.size || digest !== expected.digest) {
          throw new CryptoError('corrupt', 'File does not match its details');
        }
        controller.close();
      } catch (cause) {
        controller.error(
          cause instanceof CryptoError
            ? cause
            : new CryptoError('corrupt', 'File is damaged or was altered', { cause }),
        );
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

export const identityBytes = (identity: string): Bytes => {
  assertIdentity(identity);
  return utf8(identity);
};
