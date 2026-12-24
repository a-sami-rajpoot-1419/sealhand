import { fromBase64Url } from '@sealhand/crypto';
import { AppError, type ListInboxResponse } from '@sealhand/shared';
import { useCallback, useEffect, useState } from 'react';
import type { OpenAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { explain } from '@/lib/explain';
import type { OpenedInboxItem } from '@/workers/operations';

type Wire = ListInboxResponse['items'][number];

export interface InboxItem extends Omit<Wire, 'sealedIdentity' | 'sealedMetadata' | 'opens'> {
  /** Null when it was damaged or never sealed properly. */
  opened: OpenedInboxItem | null;
}

async function loadPage(
  { vault }: OpenAccount,
  before: string | null,
  signal?: AbortSignal,
): Promise<{ items: InboxItem[]; next: string | null }> {
  const { items, next } = await api.listInbox(before, signal);
  if (items.length === 0) return { items: [], next };
  const input = {
    items: items.map(({ id, sealedIdentity, sealedMetadata }) => ({
      id,
      sealedIdentity,
      sealedMetadata,
    })),
    identity: vault.keys.identity,
  };
  const opened = await runCrypto('openInbox', input, signal ? { signal } : {});
  return {
    items: items.map(({ id, state, size, openedAt, createdAt, expiresAt }, i) => ({
      id,
      state,
      size,
      openedAt,
      createdAt,
      expiresAt,
      opened: opened[i] ?? null,
    })),
    next,
  };
}

export function useInbox(account: OpenAccount) {
  const { expire } = useAccount();
  const [items, setItems] = useState<InboxItem[] | null>(null);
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
    loadPage(account, null, controller.signal).then(
      (page) => {
        setItems(page.items);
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
  }, [account, attempt, fail]);

  const loadMore = useCallback(async () => {
    try {
      const page = await loadPage(account, next);
      setItems((list) => [...(list ?? []), ...page.items]);
      setNext(page.next);
    } catch (failure) {
      fail(failure);
    }
  }, [account, next, fail]);

  const change = useCallback((id: string, now: Partial<InboxItem>) => {
    setItems((list) => list?.map((item) => (item.id === id ? { ...item, ...now } : item)) ?? null);
  }, []);

  /** The file goes, and its entry stays in the history. */
  const remove = useCallback(
    async (id: string) => {
      await api.removeInboxItem(id);
      change(id, { state: 'deleted' });
    },
    [change],
  );

  const forget = useCallback(async (id: string) => {
    await api.forgetInboxItem(id);
    setItems((list) => list?.filter((item) => item.id !== id) ?? null);
  }, []);

  const markOpened = useCallback(
    (id: string) => {
      change(id, { openedAt: new Date().toISOString() });
    },
    [change],
  );

  const reload = useCallback(() => {
    setError(null);
    setAttempt((count) => count + 1);
  }, []);

  return { items, hasMore: next !== null, error, loadMore, remove, forget, markOpened, reload };
}

export const seedOf = (item: OpenedInboxItem): Uint8Array => fromBase64Url(item.metadata.digest);
