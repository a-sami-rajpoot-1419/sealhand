import { formatLink, randomBytes, toBase64Url } from '@sealhand/crypto';
import { AppError, LIMITS, partCount } from '@sealhand/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { SealError, sealInWorker } from '@/lib/crypto-client';

export interface SendOptions {
  password: string | null;
  once: boolean;
  ageSeconds: number;
}

export interface SentFile {
  id: string;
  link: string;
  name: string;
  size: number;
  expiresAt: string;
  digest: Uint8Array;
  options: SendOptions;
  manageToken: string;
}

export type SendState =
  | { step: 'choosing' }
  | { step: 'sealing' | 'uploading'; progress: number }
  | { step: 'sent'; sent: SentFile }
  | { step: 'failed'; message: string };

function explain(error: unknown): string {
  if (error instanceof AppError) {
    if (error.code === 'rate_limited' && error.retryAfterSeconds) {
      const minutes = Math.ceil(error.retryAfterSeconds / 60);
      return `You have sent a lot of files. Please wait ${minutes} min and try again.`;
    }
    if (error.code === 'unavailable' && !navigator.onLine) {
      return 'You are offline. Reconnect and try again. Your file is still here.';
    }
    return error.message;
  }
  if (error instanceof SealError && error.message === 'unreadable') {
    return 'We could not read that file. It may have been moved or changed. Choose it again.';
  }
  return 'Your browser could not encrypt that file. Update your browser or try a different one.';
}

export function useSend() {
  const [state, setState] = useState<SendState>({ step: 'choosing' });
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const reset = useCallback(() => {
    running.current?.abort();
    setState({ step: 'choosing' });
  }, []);

  const send = useCallback(async (file: File, options: SendOptions) => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    let abandon: (() => void) | undefined;
    const manageToken = toBase64Url(randomBytes(32));
    try {
      setState({ step: 'sealing', progress: 0 });
      const sealed = await sealInWorker(
        { kind: 'seal', file, password: options.password },
        (bytes) => {
          setState({ step: 'sealing', progress: file.size ? bytes / file.size : 1 });
        },
        signal,
      );
      const { size } = sealed.body;
      setState({ step: 'uploading', progress: 0 });
      const { expiresAt } = await api.createShare(
        {
          id: sealed.id,
          manageToken,
          ...sealed.tokens,
          ...(sealed.passwordSalt !== null && { passwordSalt: sealed.passwordSalt }),
          sealedIdentity: sealed.sealedIdentity,
          size,
          ...(options.once && { maxOpens: 1 }),
          ageSeconds: options.ageSeconds,
        },
        signal,
      );
      abandon = () => {
        // Frees the space now. If this fails too, the server clears unfinished uploads later.
        api.revokeShare(sealed.id, manageToken).catch((error: unknown) => {
          // eslint-disable-next-line no-console -- harmless to the sender, useful when debugging
          console.warn('Could not remove the unfinished upload', error);
        });
      };
      const parts = partCount(size);
      for (let part = 0; part < parts; part++) {
        const start = part * LIMITS.partBytes;
        const body = sealed.body.slice(start, start + LIMITS.partBytes);
        await api.uploadPart(sealed.id, part, body, manageToken, signal);
        setState({ step: 'uploading', progress: (part + 1) / parts });
      }
      await api.completeShare(sealed.id, sealed.sealedMetadata, manageToken, signal);
      setState({
        step: 'sent',
        sent: {
          id: sealed.id,
          link: formatLink(window.location.origin, sealed.id, sealed.secret),
          name: file.name,
          size: file.size,
          expiresAt,
          digest: sealed.digest,
          options,
          manageToken,
        },
      });
    } catch (error) {
      abandon?.();
      if (signal.aborted) return;
      setState({ step: 'failed', message: explain(error) });
    }
  }, []);

  return { state, send, reset };
}
