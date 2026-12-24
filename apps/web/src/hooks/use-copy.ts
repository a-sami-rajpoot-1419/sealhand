import { useCallback, useEffect, useState } from 'react';

export type CopyStatus = 'idle' | 'copied' | 'blocked';

/** Copies a text and says for a moment that it worked. */
export function useCopy(text: string): { status: CopyStatus; copy: () => void } {
  const [status, setStatus] = useState<CopyStatus>('idle');

  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => {
      setStatus('idle');
    }, 2500);
    return () => {
      clearTimeout(timer);
    };
  }, [status]);

  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(
      () => {
        setStatus('copied');
      },
      () => {
        setStatus('blocked');
      },
    );
  }, [text]);

  return { status, copy };
}

export const COPY_BLOCKED = 'Your browser blocked copying. Select the text and copy it yourself.';
