import { parseSecret } from '@sealhand/crypto';
import { shareId } from '@sealhand/shared';

export type ReadLink =
  | { kind: 'share'; id: string; secret: string }
  /** `other` is not one of our links at all. */
  | { kind: 'inbox' | 'incomplete' | 'other' };

export function readLink(text: string, site: string): ReadLink {
  const url = URL.parse(text.trim());
  if (url?.origin !== site) return { kind: 'other' };
  if (url.pathname.startsWith('/to/')) return { kind: 'inbox' };
  if (!url.pathname.startsWith('/s/')) return { kind: 'other' };
  const id = shareId.safeParse(url.pathname.slice('/s/'.length));
  try {
    parseSecret(url.hash);
  } catch {
    // Only one thing can be wrong here, and the page says it.
    return { kind: 'incomplete' };
  }
  return id.success
    ? { kind: 'share', id: id.data, secret: url.hash.slice(1) }
    : { kind: 'incomplete' };
}
