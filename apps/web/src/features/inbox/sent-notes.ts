import { fromBase64Url, fromUtf8, openNote, sealNote, toBase64Url, utf8 } from '@sealhand/crypto';
import { z } from 'zod';
import type { OpenAccount } from '@/features/account/account-actions';
import { api } from '@/lib/api';

const noteSchema = z.object({
  v: z.literal(1),
  /** The inbox it went to, as in the link. */
  inbox: z.string(),
  name: z.string(),
  size: z.number(),
  from: z.string(),
  message: z.string(),
  /** Lets this account see what became of the file, and take it back. */
  manageToken: z.string(),
  expiresAt: z.string(),
});

export type NewSentNote = Omit<z.infer<typeof noteSchema>, 'v'>;
export interface SentNote extends NewSentNote {
  id: string;
  createdAt: string;
}

const noteId = (id: string): string => `sent/${id}`;

/** What someone remembers about a file they sent to an inbox. Only their own browser can read it. */
export async function saveSentNote(
  { accountRef, vault }: OpenAccount,
  id: string,
  note: NewSentNote,
): Promise<void> {
  const text = utf8(JSON.stringify({ v: 1, ...note }));
  await api.addSentNote(id, toBase64Url(await sealNote(accountRef, vault, noteId(id), text)));
}

/** Leaves out a note that does not open, so one damaged note does not hide the others. */
export async function loadSentNotes(
  { accountRef, vault }: OpenAccount,
  before: string | null,
  signal?: AbortSignal,
): Promise<{ list: SentNote[]; next: string | null }> {
  const { notes, next } = await api.listSentNotes(before, signal);
  const read = await Promise.all(
    notes.map(async ({ id, sealed, createdAt }) => {
      try {
        const text = await openNote(accountRef, vault, noteId(id), fromBase64Url(sealed));
        return { id, createdAt, ...noteSchema.parse(JSON.parse(fromUtf8(text))) };
      } catch {
        return null;
      }
    }),
  );
  return { list: read.filter((note) => note !== null), next };
}
