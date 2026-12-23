import {
  type Bytes,
  checkReceipt,
  CryptoError,
  extendLog,
  fromBase64Url,
  LOG_START,
  parseProof,
  type ReceiptStatement,
  toBase64Url,
} from '@sealhand/crypto';
import { type Checkpoint, LOG_PAGE } from '@sealhand/shared';
import { api } from '@/lib/api';

export type ProofResult =
  | { result: 'logged' | 'not_logged'; statement: ReceiptStatement; recordedAt: Date }
  /** It agrees with itself but not with the public log. */
  | { result: 'not_in_log' }
  | { result: 'invalid' }
  | { result: 'not_a_receipt' };

/** The file brings its own checkpoint, so that is compared with the published one. */
export async function checkProof(file: string): Promise<ProofResult> {
  let proof: ReturnType<typeof parseProof>;
  try {
    proof = parseProof(file);
  } catch (error) {
    if (error instanceof CryptoError) return { result: 'not_a_receipt' };
    throw error;
  }
  const { receipt, expected } = proof;
  let statement: ReceiptStatement;
  try {
    ({ statement } = await checkReceipt(receipt, expected));
  } catch (error) {
    if (error instanceof CryptoError) return { result: 'invalid' };
    throw error;
  }
  const { recordedAt, checkpoint } = receipt;
  if (!checkpoint) return { result: 'not_logged', statement, recordedAt };
  const { checkpoints } = await api.listCheckpoints(checkpoint.seq + 1);
  const published = checkpoints.find(({ seq }) => seq === checkpoint.seq);
  if (published?.head !== toBase64Url(checkpoint.head)) return { result: 'not_in_log' };
  return { result: 'logged', statement, recordedAt };
}

/** Recomputes the log from its first entry. Returns the first checkpoint that does not fit. */
export async function recomputeLog(
  checkpoints: readonly Checkpoint[],
  signal: AbortSignal,
  onProgress: (entries: number) => void,
): Promise<{ entries: number; mismatch: number | null }> {
  const expected = new Map(checkpoints.map(({ seq, head }) => [seq, head]));
  const target = Math.max(0, ...expected.keys());
  let head: Bytes = LOG_START;
  let seq = 0;
  while (seq < target) {
    const { entries } = await api.readLog(seq, signal);
    for (const entry of entries) {
      head = await extendLog(head, [fromBase64Url(entry)]);
      seq++;
      const published = expected.get(seq);
      if (published !== undefined && published !== toBase64Url(head)) {
        return { entries: seq, mismatch: seq };
      }
    }
    onProgress(seq);
    // Entries that should be there are missing.
    if (entries.length < LOG_PAGE && seq < target) return { entries: seq, mismatch: target };
  }
  return { entries: seq, mismatch: null };
}
