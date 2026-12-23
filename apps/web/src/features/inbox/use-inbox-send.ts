import { type InboxNote, randomBytes, toBase64Url } from '@sealhand/crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { explain } from '@/lib/explain';
import { abandonUpload, uploadSealed } from '@/lib/transfer';

export interface Delivery {
  id: string;
  manageToken: string;
  name: string;
  size: number;
  expiresAt: string;
}

type State =
  | { step: 'choosing' }
  | { step: 'sealing' | 'uploading'; progress: number }
  | { step: 'sent'; delivery: Delivery }
  | { step: 'failed'; message: string };

/** Seals a file with the owner's key, which the caller has checked against the link. */
export function useInboxSend(inbox: string, recipient: string) {
  const [state, setState] = useState<State>({ step: 'choosing' });
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const reset = useCallback(() => {
    running.current?.abort();
    setState({ step: 'choosing' });
  }, []);

  const send = useCallback(
    async (file: File, note: InboxNote) => {
      const controller = new AbortController();
      running.current = controller;
      const { signal } = controller;
      const manageToken = toBase64Url(randomBytes(32));
      let abandon: (() => void) | undefined;
      try {
        setState({ step: 'sealing', progress: 0 });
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
        setState({ step: 'sent', delivery });
      } catch (error) {
        abandon?.();
        if (!signal.aborted) setState({ step: 'failed', message: explain(error) });
      }
    },
    [inbox, recipient],
  );

  return { state, send, reset };
}
