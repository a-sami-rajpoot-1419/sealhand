import {
  checkPayee,
  decodeKnownPayee,
  encodeKnownPayee,
  fromBase64Url,
  type KnownPayee,
  openNote,
  randomBytes,
  sealNote,
  type SignedPayment,
  toBase64Url,
  toKnownPayee,
} from '@sealhand/crypto';
import type { OpenAccount } from '@/features/account/account-actions';
import { api } from '@/lib/api';

export interface SavedPayee extends KnownPayee {
  id: string;
}

const noteId = (id: string): string => `payee/${id}`;

/**
 * `unreadable` counts entries that did not open. They must not pass silently: a hidden entry could
 * be the one that would have raised a warning.
 */
export async function loadPayees(
  { accountRef, vault }: OpenAccount,
  signal?: AbortSignal,
): Promise<{ payees: SavedPayee[]; unreadable: number }> {
  const { payees } = await api.listPayees(signal);
  const read = await Promise.all(
    payees.map(async ({ id, sealed }) => {
      try {
        const note = await openNote(accountRef, vault, noteId(id), fromBase64Url(sealed));
        return { id, ...decodeKnownPayee(note) };
      } catch {
        return null;
      }
    }),
  );
  const found = read.filter((payee) => payee !== null);
  return { payees: found, unreadable: read.length - found.length };
}

/** Remembers a confirmed payment and forgets the entry it replaces. */
export async function savePayee(
  { accountRef, vault }: OpenAccount,
  payment: SignedPayment,
  known: readonly SavedPayee[],
): Promise<void> {
  const id = toBase64Url(randomBytes(16));
  const note = encodeKnownPayee(toKnownPayee(payment));
  await api.addPayee(id, toBase64Url(await sealNote(accountRef, vault, noteId(id), note)));
  const check = checkPayee(payment, known);
  if (check.result === 'new') return;
  const old = known.find((payee) => payee === check.before);
  if (old) await api.removePayee(old.id);
}
