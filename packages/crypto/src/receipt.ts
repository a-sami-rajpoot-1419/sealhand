/**
 * Receipts: a signed note that a file was opened, kept in a log where each entry covers the ones
 * before it. Changing or removing an old entry changes every later value.
 */
import { z } from './zod-config.ts';
import { type Bytes, concat, frame, fromBase64Url, fromUtf8, toBase64Url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { sha256 } from './hash.ts';
import { receiptKey, sign, verify } from './sign.ts';

const statement = z.object({
  v: z.literal(1),
  share: z.string(),
  /** SHA-256 of the encrypted file that was opened. */
  digest: z.string(),
  /** SHA-256 of the one-time token for this opening, so a receipt cannot be reused for another. */
  opening: z.string(),
  /** The opener's own clock. */
  openedAt: z.iso.datetime(),
});
export type ReceiptStatement = z.infer<typeof statement>;

export interface SignedReceipt {
  readonly payload: Bytes;
  readonly signature: Bytes;
}

/** A receipt as the log recorded it. */
export interface LoggedReceipt extends SignedReceipt {
  readonly recordedAt: Date;
  readonly seq: number;
  /** The log's value just before this receipt. */
  readonly before: Bytes;
  /** The entries after this one, up to the checkpoint. */
  readonly later: readonly Bytes[];
  readonly checkpoint: { readonly seq: number; readonly head: Bytes } | null;
}

/** Call only after the whole file was decrypted and checked. */
export async function signReceipt(
  identity: string,
  share: string,
  digest: string,
  grantToken: string,
): Promise<SignedReceipt> {
  const content: ReceiptStatement = {
    v: 1,
    share,
    digest,
    opening: toBase64Url(await sha256(utf8(grantToken))),
    openedAt: new Date().toISOString(),
  };
  const payload = utf8(JSON.stringify(content));
  return { payload, signature: sign(await receiptKey(identity), 'receipt', payload) };
}

export function readReceipt(
  { payload, signature }: SignedReceipt,
  publicKey: Bytes,
): ReceiptStatement {
  verify(publicKey, 'receipt', payload, signature);
  try {
    return statement.parse(JSON.parse(fromUtf8(payload)));
  } catch (cause) {
    throw new CryptoError('corrupt', 'Receipt is not readable', { cause });
  }
}

/** The log starts from 32 zero bytes. */
export const LOG_START: Bytes = new Uint8Array(32);

/** The database computes the same value when it records a receipt. */
export async function logEntry(receipt: SignedReceipt, recordedAt: Date): Promise<Bytes> {
  const time = new Uint8Array(8);
  new DataView(time.buffer).setBigUint64(0, BigInt(recordedAt.getTime()));
  return sha256(frame(receipt.payload, receipt.signature, time));
}

/** Each value of the log is SHA-256(the value before || the new entry). */
export async function extendLog(head: Bytes, entries: readonly Bytes[]): Promise<Bytes> {
  let value = head;
  for (const entry of entries) value = await sha256(concat(value, entry));
  return value;
}

/** What the sender kept, privately, when the file was sent. */
export interface ExpectedReceipt {
  readonly share: string;
  readonly digest: string;
  readonly publicKey: Bytes;
}

/**
 * Throws unless the receipt is for this file, signed with its key, and part of the log.
 * `logged` is false while the next checkpoint has not been made yet.
 */
export async function checkReceipt(
  receipt: LoggedReceipt,
  expected: ExpectedReceipt,
): Promise<{ statement: ReceiptStatement; logged: boolean }> {
  const content = readReceipt(receipt, expected.publicKey);
  if (content.share !== expected.share || content.digest !== expected.digest) {
    throw new CryptoError('corrupt', 'Receipt is for another file');
  }
  const { checkpoint, seq, later } = receipt;
  if (!checkpoint) return { statement: content, logged: false };
  const entry = await logEntry(receipt, receipt.recordedAt);
  const head = await extendLog(receipt.before, [entry, ...later]);
  if (checkpoint.seq !== seq + later.length || toBase64Url(head) !== toBase64Url(checkpoint.head)) {
    throw new CryptoError('corrupt', 'Receipt does not match the log');
  }
  return { statement: content, logged: true };
}

const text = z.string().max(4096);
const proofSchema = z.object({
  sealhandReceipt: z.literal(1),
  share: text,
  digest: text,
  publicKey: text,
  payload: text,
  signature: text,
  recordedAt: z.iso.datetime(),
  seq: z.number().int().positive(),
  before: text,
  later: z.array(text).max(1000),
  checkpoint: z.object({ seq: z.number().int().positive(), head: text }).nullable(),
});

/** A file that holds everything needed to check a receipt later. */
export function formatProof(receipt: LoggedReceipt, expected: ExpectedReceipt): string {
  const { checkpoint } = receipt;
  const proof: z.infer<typeof proofSchema> = {
    sealhandReceipt: 1,
    share: expected.share,
    digest: expected.digest,
    publicKey: toBase64Url(expected.publicKey),
    payload: toBase64Url(receipt.payload),
    signature: toBase64Url(receipt.signature),
    recordedAt: receipt.recordedAt.toISOString(),
    seq: receipt.seq,
    before: toBase64Url(receipt.before),
    later: receipt.later.map(toBase64Url),
    checkpoint: checkpoint && { seq: checkpoint.seq, head: toBase64Url(checkpoint.head) },
  };
  return `${JSON.stringify(proof, null, 2)}\n`;
}

export function parseProof(file: string): { receipt: LoggedReceipt; expected: ExpectedReceipt } {
  try {
    const proof = proofSchema.parse(JSON.parse(file));
    const { checkpoint, share, digest, seq } = proof;
    return {
      expected: { share, digest, publicKey: fromBase64Url(proof.publicKey) },
      receipt: {
        payload: fromBase64Url(proof.payload),
        signature: fromBase64Url(proof.signature),
        recordedAt: new Date(proof.recordedAt),
        seq,
        before: fromBase64Url(proof.before),
        later: proof.later.map(fromBase64Url),
        checkpoint: checkpoint && { seq: checkpoint.seq, head: fromBase64Url(checkpoint.head) },
      },
    };
  } catch (cause) {
    throw new CryptoError('invalid_input', 'Not a receipt file', { cause });
  }
}
