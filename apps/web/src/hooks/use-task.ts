import { useCallback, useEffect, useRef, useState } from 'react';
import { explain } from '@/lib/explain';

interface Task {
  busy: boolean;
  error: string | null;
  /** Runs one action at a time and resolves to whether it succeeded. */
  run: (work: () => Promise<void>, describe?: (error: unknown) => string) => Promise<boolean>;
  setError: (error: string | null) => void;
}

/** Tracks a button's work: shows it is busy, blocks double presses and explains failures. */
export function useTask(): Task {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback<Task['run']>(async (work, describe = explain) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (failure) {
      if (mounted.current) setError(describe(failure));
      return false;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  return { busy, error, run, setError };
}
