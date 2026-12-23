import { AppError } from '@sealhand/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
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

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountState>(() =>
    readHint() ? { ...OUT, status: 'checking' } : OUT,
  );

  const expire = useCallback(() => {
    writeHint(false);
    setState(OUT);
  }, []);

  useEffect(() => {
    if (!readHint()) return;
    const controller = new AbortController();
    api.getAccount(controller.signal).then(
      ({ email }) => {
        setState((now) => (now.status === 'checking' ? { ...now, status: 'in', email } : now));
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        // Only a clear "no" forgets the session. An outage leaves the hint for the next visit.
        if (error instanceof AppError && error.code === 'unauthenticated') writeHint(false);
        setState((now) => (now.status === 'checking' ? OUT : now));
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
        setState({ status: 'in', email, account });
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
