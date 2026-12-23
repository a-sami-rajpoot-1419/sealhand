import { formatLink, randomBytes, sealNote, toBase64Url, utf8 } from '@sealhand/crypto';
import { AppError, LIMITS, partCount } from '@sealhand/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount } from '@/features/account/account-context';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { explain } from '@/lib/explain';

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

/** A failure the person has to know about, already in plain words. */
class SendStopped extends Error {
  override readonly name = 'SendStopped';
}

export function useSend() {
  const { status, account, expire } = useAccount();
  const [state, setState] = useState<SendState>({ step: 'choosing' });
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const reset = useCallback(() => {
    running.current?.abort();
    setState({ step: 'choosing' });
  }, []);

  const send = useCallback(
    async (file: File, options: SendOptions) => {
      const controller = new AbortController();
      running.current = controller;
      const { signal } = controller;
      let abandon: (() => void) | undefined;
      const manageToken = toBase64Url(randomBytes(32));
      try {
        setState({ step: 'sealing', progress: 0 });
        const sealed = await runCrypto(
          'seal',
          { file, password: options.password },
          {
            signal,
            onProgress: (bytes) => {
              setState({ step: 'sealing', progress: file.size ? bytes / file.size : 1 });
            },
          },
        );
        const { size } = sealed.body;
        setState({ step: 'uploading', progress: 0 });
        const sealedLabel =
          account &&
          toBase64Url(
            await sealNote(account.accountRef, account.vault, sealed.id, utf8(file.name)),
          );
        const request = {
          id: sealed.id,
          manageToken,
          ...sealed.tokens,
          ...(sealed.passwordSalt !== null && { passwordSalt: sealed.passwordSalt }),
          sealedIdentity: sealed.sealedIdentity,
          size,
          ...(options.once && { maxOpens: 1 }),
          ageSeconds: options.ageSeconds,
          ...(sealedLabel && { sealedLabel }),
        };
        const create = () => api.createShare(request, signal);
        const { expiresAt } = await create().catch(async (error: unknown) => {
          if (!(error instanceof AppError) || error.code !== 'unauthenticated') throw error;
          // The browser still holds a cookie for a session that has ended. Clear it.
          await api.signOut();
          expire();
          if (status === 'in') {
            throw new SendStopped(
              'You have been signed out. Sign in again, or send without an account.',
            );
          }
          return create();
        });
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
        setState({
          step: 'failed',
          message: error instanceof SendStopped ? error.message : explain(error),
        });
      }
    },
    [status, account, expire],
  );

  return { state, send, reset };
}
