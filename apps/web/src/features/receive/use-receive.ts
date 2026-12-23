import { type Bytes, type FileMetadata, fromBase64Url, parseSecret } from '@sealhand/crypto';
import {
  AppError,
  type OpenShareResponse,
  partCount,
  type PeekShareResponse,
} from '@sealhand/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { saveBlob } from '@/lib/download';
import { explain } from '@/lib/explain';
import { safeFileName } from '@/lib/file-name';

export interface OpenedFile {
  name: string;
  size: number;
  digest: Bytes;
}

export type ReceiveState =
  | { step: 'checking' }
  | { step: 'incomplete' }
  | { step: 'gone' }
  | { step: 'unreachable'; message: string }
  | { step: 'ready'; share: PeekShareResponse; busy: boolean; error: string | null }
  | { step: 'downloading' | 'unsealing'; file: OpenedFile; progress: number }
  /** The link is used, but this page can still fetch the file for a while. */
  | { step: 'interrupted'; file: OpenedFile; message: string }
  | { step: 'saved'; file: OpenedFile };

interface Opened {
  reply: OpenShareResponse;
  identity: string;
  metadata: FileMetadata;
  file: OpenedFile;
}

function readSecret(text: string): Bytes | null {
  try {
    return parseSecret(text);
  } catch {
    // Only one thing can be wrong here, and the page says it: the link is incomplete.
    return null;
  }
}

const isGone = (error: unknown): boolean =>
  error instanceof AppError &&
  (error.code === 'gone' || error.code === 'not_found' || error.code === 'bad_request');

/** Mount with a `key` per link, so state from one link can never reach another. */
export function useReceive(shareId: string, secretText: string) {
  const [secret] = useState(() => readSecret(secretText));
  const [state, setState] = useState<ReceiveState>({ step: secret ? 'checking' : 'incomplete' });
  const [attempt, setAttempt] = useState(0);
  const opened = useRef<Opened | null>(null);
  const saved = useRef<Blob | null>(null);
  const page = useRef(new AbortController());

  useEffect(() => {
    if (!secret) return;
    const controller = new AbortController();
    page.current = controller;
    const { signal } = controller;
    const check = async (): Promise<void> => {
      const { linkToken } = await runCrypto('linkKeys', { secret }, { signal });
      const share = await api.peekShare(shareId, linkToken, signal);
      setState({ step: 'ready', share, busy: false, error: null });
    };
    check().catch((error: unknown) => {
      if (signal.aborted) return;
      setState(isGone(error) ? { step: 'gone' } : { step: 'unreachable', message: explain(error) });
    });
    return () => {
      controller.abort();
    };
  }, [shareId, secret, attempt]);

  const fetchFile = useCallback(async (): Promise<void> => {
    if (!opened.current) return;
    const { reply, identity, metadata, file } = opened.current;
    const { signal } = page.current;
    try {
      setState({ step: 'downloading', file, progress: 0 });
      const parts: Blob[] = [];
      const count = partCount(reply.size);
      for (let part = 0; part < count; part++) {
        parts.push(await api.downloadPart(shareId, part, reply.grantToken, signal));
        setState({ step: 'downloading', file, progress: (part + 1) / count });
      }
      const body = new Blob(parts);
      setState({ step: 'unsealing', file, progress: 0 });
      // Resolves only after every byte is checked, so a damaged file is never saved.
      const plain = await runCrypto(
        'decrypt',
        { body, identity, metadata },
        {
          signal,
          onProgress: (bytes) => {
            setState({ step: 'unsealing', file, progress: bytes / body.size });
          },
        },
      );
      saved.current = plain;
      saveBlob(plain, file.name);
      setState({ step: 'saved', file });
    } catch (error) {
      if (signal.aborted) return;
      setState({ step: 'interrupted', file, message: explain(error) });
    }
  }, [shareId]);

  const open = useCallback(
    async (share: PeekShareResponse, password: string | null): Promise<void> => {
      if (!secret) return;
      const { signal } = page.current;
      setState({ step: 'ready', share, busy: true, error: null });
      try {
        const salt = share.passwordSalt;
        const keys = await runCrypto(
          'linkKeys',
          salt !== null && password !== null
            ? { secret, password: { password, salt: fromBase64Url(salt) } }
            : { secret },
          { signal },
        );
        const reply = await api.openShare(shareId, keys);
        const { identity, metadata } = await runCrypto(
          'openDetails',
          {
            shareId,
            wrapKey: keys.wrapKey,
            sealedIdentity: reply.sealedIdentity,
            sealedMetadata: reply.sealedMetadata,
          },
          { signal },
        );
        const file = {
          name: safeFileName(metadata.name),
          size: metadata.size,
          digest: fromBase64Url(metadata.digest),
        };
        opened.current = { reply, identity, metadata, file };
      } catch (error) {
        if (signal.aborted) return;
        setState(
          isGone(error)
            ? { step: 'gone' }
            : { step: 'ready', share, busy: false, error: explain(error) },
        );
        return;
      }
      await fetchFile();
    },
    [secret, shareId, fetchFile],
  );

  const checkAgain = useCallback(() => {
    setState({ step: 'checking' });
    setAttempt((count) => count + 1);
  }, []);

  const saveAgain = useCallback(() => {
    if (saved.current && opened.current) saveBlob(saved.current, opened.current.file.name);
  }, []);

  return { state, open, fetchFile, checkAgain, saveAgain };
}
