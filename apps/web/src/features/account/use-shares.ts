import { AppError, type ListSharesResponse } from '@sealhand/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { explain } from '@/lib/explain';
import { useAccount } from './account-context';
import { type Label, openLabel } from './label';

export type Share = ListSharesResponse['shares'][number];

const REFRESH_MS = 30_000;

/** Puts the newest page over what is shown, and returns the same list when nothing changed. */
function merge(list: Share[], newest: Share[]): Share[] {
  const fresh = new Map(newest.map((share) => [share.id, share]));
  const known = new Set(list.map(({ id }) => id));
  const next = [
    ...newest.filter(({ id }) => !known.has(id)),
    ...list.map((share) => fresh.get(share.id) ?? share),
  ];
  return JSON.stringify(next) === JSON.stringify(list) ? list : next;
}

export function useShares() {
  const { account, expire } = useAccount();
  const [shares, setShares] = useState<Share[] | null>(null);
  const [labels, setLabels] = useState<ReadonlyMap<string, Label>>(new Map());
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const fail = useCallback(
    (failure: unknown) => {
      if (failure instanceof AppError && failure.code === 'unauthenticated') expire('elsewhere');
      else setError(explain(failure));
    },
    [expire],
  );

  useEffect(() => {
    const controller = new AbortController();
    api.listShares(null, controller.signal).then(
      (page) => {
        setShares(page.shares);
        setNext(page.next);
        setError(null);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) fail(failure);
      },
    );
    return () => {
      controller.abort();
    };
  }, [attempt, fail]);

  // Links are opened and end while this page is being looked at.
  const watching = shares?.some(({ state }) => state === 'ready') ?? false;
  useEffect(() => {
    if (!watching) return;
    const controller = new AbortController();
    const refresh = (): void => {
      if (document.hidden) return;
      api.listShares(null, controller.signal).then(
        ({ shares: newest }) => {
          setShares((list) => list && merge(list, newest));
        },
        (failure: unknown) => {
          // A missed refresh is tried again soon. Only an ended session needs an answer now.
          if (failure instanceof AppError && failure.code === 'unauthenticated')
            expire('elsewhere');
        },
      );
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [watching, expire]);

  useEffect(() => {
    if (!account || !shares) return;
    let current = true;
    const read = async (): Promise<void> => {
      const found = await Promise.all(
        shares.map(async (share) => [share.id, await openLabel(account, share)] as const),
      );
      if (!current) return;
      setLabels(new Map(found.flatMap(([id, label]) => (label === null ? [] : [[id, label]]))));
    };
    void read();
    return () => {
      current = false;
    };
  }, [account, shares]);

  const loadMore = useCallback(async () => {
    try {
      const page = await api.listShares(next);
      setShares((list) => [...(list ?? []), ...page.shares]);
      setNext(page.next);
    } catch (failure) {
      fail(failure);
    }
  }, [next, fail]);

  const stop = useCallback(
    async (id: string) => {
      try {
        await api.stopShare(id);
        setShares(
          (list) =>
            list?.map((share) => (share.id === id ? { ...share, state: 'revoked' } : share)) ??
            null,
        );
      } catch (failure) {
        fail(failure);
      }
    },
    [fail],
  );

  const reload = useCallback(() => {
    setError(null);
    setAttempt((count) => count + 1);
  }, []);

  return { shares, labels, hasMore: next !== null, error, loadMore, stop, reload };
}
