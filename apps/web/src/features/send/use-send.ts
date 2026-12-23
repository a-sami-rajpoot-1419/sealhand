import { formatLink, type PaymentDetails, randomBytes, toBase64Url } from '@sealhand/crypto';
import { AppError } from '@sealhand/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount } from '@/features/account/account-context';
import { sealLabel } from '@/features/account/label';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { explain } from '@/lib/explain';
import { safeFileName } from '@/lib/file-name';
import { abandonUpload, uploadSealed } from '@/lib/transfer';
import type { SealedShare } from '@/workers/operations';

export interface SendOptions {
  password: string | null;
  once: boolean;
  ageSeconds: number;
}

/** Payment details are signed, so they need an open account. */
export type Content = { file: File } | { payment: PaymentDetails };

export interface SentItem {
  id: string;
  link: string;
  name: string;
  /** Null for payment details, where it would mean nothing. */
  size: number | null;
  expiresAt: string;
  digest: Uint8Array;
  options: SendOptions;
  manageToken: string;
  /** Payment details only: what the sender reads out on the phone. */
  words: string[] | null;
  receipts: boolean;
}

export type SendState =
  | { step: 'choosing' }
  | { step: 'sealing' | 'uploading'; progress: number }
  | { step: 'sent'; sent: SentItem }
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
    async (content: Content, options: SendOptions) => {
      const controller = new AbortController();
      running.current = controller;
      const { signal } = controller;
      const { password } = options;

      const seal = async (): Promise<SealedShare & { words?: string[] }> => {
        if ('file' in content) {
          const { file } = content;
          const onProgress = (bytes: number): void => {
            setState({ step: 'sealing', progress: file.size ? bytes / file.size : 1 });
          };
          return runCrypto('seal', { file, password }, { signal, onProgress });
        }
        if (!account) throw new SendStopped('Unlock your account to sign payment details.');
        const signingSeed = account.vault.signing.seed;
        const input = { details: content.payment, signingSeed, password };
        return runCrypto('sealPayment', input, { signal });
      };

      let abandon: (() => void) | undefined;
      const manageToken = toBase64Url(randomBytes(32));
      try {
        setState({ step: 'sealing', progress: 0 });
        const sealed = await seal();
        const name =
          'file' in content ? content.file.name : `Payment details for ${content.payment.payee}`;
        setState({ step: 'uploading', progress: 0 });
        // Without an unlocked account there is nowhere safe to keep the receipt key.
        const history = account && {
          receiptKey: sealed.receiptKey,
          sealedLabel: await sealLabel(account, sealed.id, {
            name: safeFileName(name),
            digest: toBase64Url(sealed.digest),
            receiptKey: sealed.receiptKey,
            ...(sealed.words && { words: sealed.words }),
          }),
        };
        const request = {
          id: sealed.id,
          manageToken,
          ...sealed.tokens,
          ...(sealed.passwordSalt !== null && { passwordSalt: sealed.passwordSalt }),
          sealedIdentity: sealed.sealedIdentity,
          size: sealed.body.size,
          ...(options.once && { maxOpens: 1 }),
          ageSeconds: options.ageSeconds,
          ...history,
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
          abandonUpload(sealed.id, manageToken);
        };
        await uploadSealed(sealed, manageToken, signal, (progress) => {
          setState({ step: 'uploading', progress });
        });
        setState({
          step: 'sent',
          sent: {
            id: sealed.id,
            link: formatLink(window.location.origin, sealed.id, sealed.secret),
            name,
            size: 'file' in content ? content.file.size : null,
            expiresAt,
            digest: sealed.digest,
            options,
            manageToken,
            words: sealed.words ?? null,
            receipts: history !== null,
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
