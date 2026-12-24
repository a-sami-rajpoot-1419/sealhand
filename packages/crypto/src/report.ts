/** Lets someone who opened a file show it to the operator, and nobody else. */
import { z } from './zod-config.ts';
import { type Bytes, fromUtf8, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { decryptBytes, encryptBytes } from './file.ts';

const reportKeySchema = z.object({ v: z.literal(1), share: z.string(), identity: z.string() });

/** Seals the key of one file for the operator. The key opens that file and nothing else. */
export function sealReportKey(share: string, identity: string, operator: string): Promise<Bytes> {
  const record: z.infer<typeof reportKeySchema> = { v: 1, share, identity };
  return encryptBytes(utf8(JSON.stringify(record)), operator);
}

/** Returns the file's key. Anyone who can report could send a wrong one, so expect failures. */
export async function openReportKey(
  sealed: Bytes,
  share: string,
  operatorIdentity: string,
): Promise<string> {
  const text = fromUtf8(await decryptBytes(sealed, operatorIdentity));
  let record: z.infer<typeof reportKeySchema>;
  try {
    record = reportKeySchema.parse(JSON.parse(text));
  } catch (cause) {
    throw new CryptoError('corrupt', 'The shared key is not readable', { cause });
  }
  if (record.share !== share) throw new CryptoError('corrupt', 'The key is for another file');
  return record.identity;
}
