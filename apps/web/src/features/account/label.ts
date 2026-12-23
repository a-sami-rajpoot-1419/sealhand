import { fromBase64Url, fromUtf8, openNote, sealNote, toBase64Url, utf8 } from '@sealhand/crypto';
import { z } from 'zod';
import type { OpenAccount } from './account-actions';

const labelSchema = z.object({
  v: z.literal(1),
  name: z.string(),
  /** Kept here, sealed, so the server cannot swap what receipts are checked against. */
  digest: z.string(),
  receiptKey: z.string(),
  /** Only for payment details. */
  words: z.array(z.string()).optional(),
});

/** What a sender remembers about a sent file. Only their own browser can read it. */
export type Label = z.infer<typeof labelSchema>;

export async function sealLabel(
  { accountRef, vault }: OpenAccount,
  id: string,
  label: Omit<Label, 'v'>,
): Promise<string> {
  const text = JSON.stringify({ v: 1, ...label } satisfies Label);
  return toBase64Url(await sealNote(accountRef, vault, id, utf8(text)));
}

export async function openLabel(
  { accountRef, vault }: OpenAccount,
  share: { id: string; sealedLabel: string | null },
): Promise<Label | null> {
  if (share.sealedLabel === null) return null;
  try {
    const note = await openNote(accountRef, vault, share.id, fromBase64Url(share.sealedLabel));
    return labelSchema.parse(JSON.parse(fromUtf8(note)));
  } catch {
    // One unreadable label must not hide the rest of the list. It shows as having no name.
    return null;
  }
}
