import { type AccountResponse, AppError } from '@sealhand/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { markActive } from '@/lib/activity';
import { api } from '@/lib/api';
import type { OpenAccount } from './account-actions';
import { AccountContext, type AccountState, type Ended } from './account-context';
import { forgetConfirming, missedKey } from './confirming';
import type { Profile } from './profile';

// The session cookie is invisible to scripts on purpose. This only remembers that there may be
// one, so visitors without an account cause no request.
const HINT = 'signed-in';
const OUT: AccountState = { status: 'out', email: null, account: null, ended: null };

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

/** Name and country, opened with the account's own key. */
function useProfile(account: OpenAccount | null, details: AccountResponse | null) {
  const [opened, setOpened] = useState<{ by: OpenAccount; profile: Profile | undefined } | null>(
    null,
  );
  const sealed = details?.sealedProfile;

  useEffect(() => {
    if (!account || !sealed) return;
    let current = true;
    const open = async (): Promise<void> => {
      // Loaded here, because most visitors have no account and need no encryption code.
      const { openProfile } = await import('./profile');
      const profile = await openProfile(account, sealed);
      if (current) setOpened({ by: account, profile });
    };
    open().catch((error: unknown) => {
      // eslint-disable-next-line no-console -- the page works without a name, so only note it
      console.warn('The name could not be read', error);
    });
    return () => {
      current = false;
    };
  }, [account, sealed]);

  if (!account || sealed === undefined) return undefined;
  if (sealed === null) return null;
  // After a change, the old one stays until the new one is open. Forms on the page would lose their state.
  return opened?.by === account ? opened.profile : undefined;
}

export function AccountProvider({ children }: { children: ReactNode }) {
  // Finished HTML is made for a visitor without an account, and must first be shown like that.
  const hydrated = useHydrated();
  /** Null until the server has answered or the person has signed in or out. */
  const [known, setKnown] = useState<AccountState | null>(null);
  const [details, setDetails] = useState<AccountResponse | null>(null);
  /** Changes with every sign-in and sign-out, so a late answer is not taken for the new account's. */
  const visit = useRef(0);
  const state = known ?? (hydrated && readHint() ? CHECKING : OUT);
  const profile = useProfile(state.account, details);

  const forget = useCallback((ended: Ended | null) => {
    visit.current++;
    setKnown({ ...OUT, ended });
    setDetails(null);
  }, []);

  const expire = useCallback(
    (why: Ended | null) => {
      writeHint(false);
      forget(why);
    },
    [forget],
  );

  const refresh = useCallback(async () => {
    const asked = visit.current;
    try {
      const reply = await api.getAccount();
      if (asked !== visit.current) return;
      setDetails(reply);
      setKnown((now) => (now?.status === 'in' ? { ...now, email: reply.email } : now));
    } catch (error) {
      if (asked !== visit.current) return;
      if (error instanceof AppError && error.code === 'unauthenticated') expire('elsewhere');
      // eslint-disable-next-line no-console -- the pages that need this say so themselves
      else console.warn('Could not load the account', error);
    }
  }, [expire]);

  useEffect(() => {
    if (!readHint()) return;
    const controller = new AbortController();
    api.getAccount(controller.signal).then(
      (reply) => {
        setKnown((now) => now ?? { ...OUT, status: 'in', email: reply.email });
        setDetails((now) => now ?? reply);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        // Only a clear "no" forgets the session. An outage leaves the hint for the next visit.
        const ended = error instanceof AppError && error.code === 'unauthenticated';
        if (ended) writeHint(false);
        setKnown((now) => now ?? { ...OUT, ended: ended ? 'elsewhere' : null });
      },
    );
    return () => {
      controller.abort();
    };
  }, []);

  // Signing out in one tab signs out all of them.
  useEffect(() => {
    const follow = ({ key, newValue }: StorageEvent): void => {
      if (key === HINT && newValue === null) forget(null);
    };
    window.addEventListener('storage', follow);
    return () => {
      window.removeEventListener('storage', follow);
    };
  }, [forget]);

  const value = useMemo(
    () => ({
      ...state,
      details,
      profile,
      enter(email: string, account: OpenAccount) {
        visit.current++;
        markActive();
        writeHint(true);
        if (!missedKey(email)) forgetConfirming();
        setKnown({ status: 'in', email, account, ended: null });
        void refresh();
      },
      refresh,
      async signOut() {
        await api.signOut();
        expire(null);
      },
      expire,
    }),
    [state, details, profile, refresh, expire],
  );

  return <AccountContext value={value}>{children}</AccountContext>;
}
