import type { InboxNote } from '@sealhand/crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { explain } from '@/lib/explain';
import { abandonUpload, uploadSealed } from '@/lib/transfer';
import type { InboxTarget } from './use-inbox-target';

export interface Delivery {
  id: string;
  manageToken: string;
  name: string;
  size: number;
  expiresAt: string;
  /** Whether the sender finds it in their own sent files later. */
  remembered: boolean;
}

type State =
  | { step: 'choosing' }
  | { step: 'sealing' | 'uploading'; progress: number }
  | { step: 'sent'; delivery: Delivery }
  | { step: 'failed'; message: string };

/** Long texts are cut, because a remembered entry has a fixed amount of room. */
const cut = (text: string): string => (text.length > 120 ? `${text.slice(0, 119)}…` : text);

async function remember(
  account: OpenAccount | null,
  inbox: string,
  delivery: Omit<Delivery, 'remembered'>,
  note: InboxNote,
): Promise<boolean> {
  if (!account) return false;
  const { id, name, size, manageToken, expiresAt } = delivery;
  try {
    const { saveSentNote } = await import('./sent-notes');
    await saveSentNote(account, id, {
      inbox,
      name: cut(name),
      size,
      from: note.from,
      message: cut(note.message),
      manageToken,
      expiresAt,
    });
    return true;
  } catch (error) {
    // It is delivered either way. The page then says that it can only be taken back from there.
    // eslint-disable-next-line no-console -- otherwise there would be no trace of it
    console.warn('Could not remember what was sent', error);
    return false;
  }
}

/** Seals a file with the owner's key, which the caller has checked against the link. */
export function useInboxSend() {
  const { account } = useAccount();
  const [state, setState] = useState<State>({ step: 'choosing' });
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const reset = useCallback(() => {
    running.current?.abort();
    setState({ step: 'choosing' });
  }, []);

  const send = useCallback(
    async ({ id: inbox, recipient }: InboxTarget, file: File, note: InboxNote) => {
      const controller = new AbortController();
      running.current = controller;
      const { signal } = controller;
      let abandon: (() => void) | undefined;
      try {
        setState({ step: 'sealing', progress: 0 });
        const { randomBytes, toBase64Url } = await import('@sealhand/crypto');
        const manageToken = toBase64Url(randomBytes(32));
        const onProgress = (bytes: number): void => {
          setState({ step: 'sealing', progress: file.size ? bytes / file.size : 1 });
        };
        const input = { file, recipient, note };
        const sealed = await runCrypto('sealForInbox', input, { signal, onProgress });
        const { id, sealedIdentity, body } = sealed;
        setState({ step: 'uploading', progress: 0 });
        const request = { id, manageToken, sealedIdentity, size: body.size };
        const { expiresAt } = await api.createInboxItem(inbox, request, signal);
        abandon = () => {
          abandonUpload(id, manageToken);
        };
        await uploadSealed(sealed, manageToken, signal, (progress) => {
          setState({ step: 'uploading', progress });
        });
        const delivery = { id, manageToken, name: file.name, size: file.size, expiresAt };
        const remembered = await remember(account, inbox, delivery, note);
        abandon = undefined;
        if (!signal.aborted) setState({ step: 'sent', delivery: { ...delivery, remembered } });
      } catch (error) {
        abandon?.();
        if (!signal.aborted) setState({ step: 'failed', message: explain(error) });
      }
    },
    [account],
  );

  return { state, send, reset };
}
