import { AppError } from '@sealhand/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { api } from '@/lib/api';
import { AccountContext, type AccountState } from './account-context';

// The session cookie is invisible to scripts on purpose. This only remembers that there may be
// one, so visitors without an account cause no request.
const HINT = 'signed-in';
const OUT: AccountState = { status: 'out', email: null, account: null };

function readHint(): boolean {
  try {
    return localStorage.getItem(HINT) === 'yes';
  } catch {
    // Storage is blocked. The person signs in again on each visit.
    return false;
  }
}

function writeHint(on: boolean): void {
  try {
    if (on) localStorage.setItem(HINT, 'yes');
    else localStorage.removeItem(HINT);
  } catch {
    // Same as above: nothing to remember it with.
  }
}

const CHECKING: AccountState = { ...OUT, status: 'checking' };

export function AccountProvider({ children }: { children: ReactNode }) {
  // Finished HTML is made for a visitor without an account, and must first be shown like that.
  const hydrated = useHydrated();
  /** Null until the server has answered or the person has signed in or out. */
  const [known, setKnown] = useState<AccountState | null>(null);
  const state = known ?? (hydrated && readHint() ? CHECKING : OUT);

  const expire = useCallback(() => {
    writeHint(false);
    setKnown(OUT);
  }, []);

  useEffect(() => {
    if (!readHint()) return;
    const controller = new AbortController();
    api.getAccount(controller.signal).then(
      ({ email }) => {
        setKnown((now) => now ?? { ...OUT, status: 'in', email });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        // Only a clear "no" forgets the session. An outage leaves the hint for the next visit.
        if (error instanceof AppError && error.code === 'unauthenticated') writeHint(false);
        setKnown((now) => now ?? OUT);
      },
    );
    return () => {
      controller.abort();
    };
  }, []);

  const value = useMemo(
    () => ({
      ...state,
      enter(email: string, account: NonNullable<AccountState['account']>) {
        writeHint(true);
        setKnown({ status: 'in', email, account });
      },
      async signOut() {
        await api.signOut();
        expire();
      },
      expire,
    }),
    [state, expire],
  );

  return <AccountContext value={value}>{children}</AccountContext>;
}
