import { fromBase64Url, fromUtf8, openNote, sealNote, toBase64Url, utf8 } from '@sealhand/crypto';
import { z } from 'zod';
import type { OpenAccount } from './account-actions';

export const NAME_MAX = 60;

const profileSchema = z.object({
  v: z.literal(1),
  first: z.string(),
  last: z.string(),
  /** Two letters, such as PK, or empty. */
  country: z.string(),
});

/** Who the account belongs to. Sealed with their own key, so we cannot read it either. */
export type Profile = Omit<z.infer<typeof profileSchema>, 'v'>;

const NOTE = 'profile';

export async function sealProfile(
  { accountRef, vault }: OpenAccount,
  profile: Profile,
): Promise<string> {
  const text = JSON.stringify({ v: 1, ...profile });
  return toBase64Url(await sealNote(accountRef, vault, NOTE, utf8(text)));
}

export async function openProfile(
  { accountRef, vault }: OpenAccount,
  sealed: string,
): Promise<Profile> {
  const note = await openNote(accountRef, vault, NOTE, fromBase64Url(sealed));
  return profileSchema.parse(JSON.parse(fromUtf8(note)));
}
