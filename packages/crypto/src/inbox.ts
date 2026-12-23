import { z } from './zod-config.ts';
import { type Bytes, frame, fromUtf8, randomBytes, toBase64Url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { decryptBytes, encryptBytes, generateKeyPair, type KeyPair, keyPairFrom } from './file.ts';
import { sha256 } from './hash.ts';

/** What a sender says about themselves. Nobody has checked it. */
export interface InboxNote {
  readonly from: string;
  readonly message: string;
}

export const INBOX_NOTE = { from: 80, message: 500 } as const;

const envelope = z.object({
  v: z.literal(1),
  share: z.string(),
  identity: z.string(),
  from: z.string().max(INBOX_NOTE.from),
  message: z.string().max(INBOX_NOTE.message),
});

/**
 * Goes after the # in an inbox link. The server hands out the public key, and this proves to the
 * sender's browser that it is the key the link's owner meant.
 */
export async function inboxFingerprint(recipient: string): Promise<Bytes> {
  return sha256(frame(utf8('sealhand/v1/inbox'), utf8(recipient)));
}

/** Throws unless `recipient` is the key that the link was made for. */
export async function checkInboxKey(recipient: string, fragment: string): Promise<Bytes> {
  const fingerprint = await inboxFingerprint(recipient);
  if (toBase64Url(fingerprint) !== fragment.replace(/^#/, '')) {
    throw new CryptoError('wrong_key', 'This key does not belong to the link');
  }
  return fingerprint;
}

export interface NewInboxItem {
  readonly shareId: string;
  readonly keys: KeyPair;
  /** The file's own key and the note, readable only by the inbox owner. */
  readonly sealedIdentity: Bytes;
}

/** Every item gets its own key, so one can be handed out without exposing the others. */
export async function createInboxItem(recipient: string, note: InboxNote): Promise<NewInboxItem> {
  const shareId = toBase64Url(randomBytes(16));
  const keys = await generateKeyPair();
  const content = envelope.safeParse({ v: 1, share: shareId, identity: keys.identity, ...note });
  if (!content.success) throw new CryptoError('invalid_input', 'The note is too long');
  const sealedIdentity = await encryptBytes(utf8(JSON.stringify(content.data)), recipient);
  return { shareId, keys, sealedIdentity };
}

export async function openInboxItem(
  shareId: string,
  sealedIdentity: Bytes,
  ownerIdentity: string,
): Promise<{ keys: KeyPair; note: InboxNote }> {
  const plain = await decryptBytes(sealedIdentity, ownerIdentity);
  try {
    const { share, identity, from, message } = envelope.parse(JSON.parse(fromUtf8(plain)));
    if (share === shareId) return { keys: await keyPairFrom(identity), note: { from, message } };
  } catch (cause) {
    throw new CryptoError('corrupt', 'Inbox item is not readable', { cause });
  }
  throw new CryptoError('corrupt', 'Inbox item belongs to another file');
}
