import type { Bytes } from '@sealhand/crypto';
import { AppError, shareId } from '@sealhand/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { explain } from '@/lib/explain';

/** Both halves of an inbox link: which inbox, and the check that its key is the right one. */
export interface InboxAddress {
  id: string;
  fragment: string;
}

export interface InboxTarget {
  id: string;
  recipient: string;
  fingerprint: Bytes;
}

export type Lookup =
  | { step: 'checking' }
  | { step: 'ready'; target: InboxTarget }
  | { step: 'gone' }
  /** The key from the server is not the one the link was made for. */
  | { step: 'wrong_key' }
  | { step: 'failed'; message: string };

/** Null when it is not an inbox link of this site. */
export function parseInboxLink(text: string): InboxAddress | null {
  try {
    const { origin, pathname, hash } = new URL(text.trim());
    const id = shareId.parse(/^\/to\/([^/]+)$/.exec(pathname)?.[1]);
    return origin === window.location.origin && hash.length > 1 ? { id, fragment: hash } : null;
  } catch {
    // Whatever is wrong with it, the answer is the same: copy the whole link again.
    return null;
  }
}

async function find({ id, fragment }: InboxAddress, signal: AbortSignal): Promise<Lookup> {
  // Loaded here, because the home page works without encryption code until someone sends.
  const { checkInboxKey, CryptoError } = await import('@sealhand/crypto');
  try {
    const { recipient } = await api.findInbox(id, signal);
    const fingerprint = await checkInboxKey(recipient, fragment);
    return { step: 'ready', target: { id, recipient, fingerprint } };
  } catch (error) {
    if (error instanceof CryptoError) return { step: 'wrong_key' };
    if (error instanceof AppError && ['not_found', 'bad_request'].includes(error.code)) {
      return { step: 'gone' };
    }
    return { step: 'failed', message: explain(error) };
  }
}

/** Fetches an inbox's key and checks it against the link. Null while there is no link. */
export function useInboxTarget(address: InboxAddress | null): {
  lookup: Lookup | null;
  again: () => void;
} {
  const id = address?.id;
  const fragment = address?.fragment;
  const [attempt, setAttempt] = useState(0);
  const key = id === undefined ? null : `${attempt}/${id}${fragment ?? ''}`;
  const [found, setFound] = useState<{ key: string; lookup: Lookup } | null>(null);

  useEffect(() => {
    if (id === undefined || fragment === undefined || key === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    find({ id, fragment }, signal)
      .catch((error: unknown): Lookup => ({ step: 'failed', message: explain(error) }))
      .then((lookup) => {
        if (!signal.aborted) setFound({ key, lookup });
      })
      // Every failure was turned into something to show above.
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [id, fragment, key]);

  return {
    lookup: key === null ? null : found?.key === key ? found.lookup : { step: 'checking' },
    again() {
      setAttempt((count) => count + 1);
    },
  };
}
