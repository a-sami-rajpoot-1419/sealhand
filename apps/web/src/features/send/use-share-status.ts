import { AppError, type ShareStatusResponse } from '@sealhand/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

const OFTEN_MS = 10_000;
const SELDOM_MS = 60_000;
/** Most links are opened soon. After this it is enough to look now and then. */
const OFTEN_FOR_MS = 10 * 60_000;

const isLive = ({ state }: ShareStatusResponse): boolean =>
  state === 'ready' || state === 'uploading';

/**
 * Follows what happens to something just sent, while its page is being looked at. Null until the
 * first answer. Without an answer the last known state stays, which is also true when offline.
 */
export function useShareStatus(
  id: string,
  manageToken: string,
  expiresAt: string,
): ShareStatusResponse | null {
  const [status, setStatus] = useState<ShareStatusResponse | null>(null);

  useEffect(() => {
    const started = Date.now();
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asking = false;
    let done = false;

    const look = async (): Promise<void> => {
      clearTimeout(timer);
      if (asking || done || document.hidden) return;
      asking = true;
      try {
        const next = await api.shareStatus(id, manageToken, signal);
        setStatus(next);
        done = !isLive(next);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof AppError && error.code === 'not_found') {
          // We forget a file about a day after it ended, for example while this computer slept.
          setStatus({ state: 'expired', opens: 0, maxOpens: null, expiresAt });
          done = true;
        }
        // Anything else is a bad connection or a busy server, and the next look may work.
      } finally {
        asking = false;
      }
      if (done) return;
      const wait = Date.now() - started < OFTEN_FOR_MS ? OFTEN_MS : SELDOM_MS;
      timer = setTimeout(() => void look(), wait);
    };
    const onVisible = (): void => {
      void look();
    };

    timer = setTimeout(() => void look(), OFTEN_MS / 2);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, manageToken, expiresAt]);

  return status;
}
