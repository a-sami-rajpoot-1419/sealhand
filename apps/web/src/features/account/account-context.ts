import type { AccountResponse } from '@sealhand/shared';
import { createContext, useContext } from 'react';
import type { OpenAccount } from './account-actions';
import type { Profile } from './profile';

/** `idle` after a while without a sign of life, `elsewhere` when the server had ended the session. */
export type Ended = 'idle' | 'elsewhere';

export interface AccountState {
  /** `checking` while asking the server whether the session cookie still works. */
  status: 'checking' | 'out' | 'in';
  email: string | null;
  /** Null when signed in but not unlocked, which happens after the page is reloaded. */
  account: OpenAccount | null;
  /** Why someone is out who did not ask for it. */
  ended: Ended | null;
}

export interface AccountActions extends AccountState {
  /** Null until the server has answered. */
  details: AccountResponse | null;
  /** Null when the account has none, and undefined while that is not known or it is locked. */
  profile: Profile | null | undefined;
  enter: (email: string, account: OpenAccount) => void;
  /** Asks the server again, after a change to the account itself. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Forgets the session after the server has ended it. */
  expire: (why: Ended | null) => void;
}

export const AccountContext = createContext<AccountActions | null>(null);

export function useAccount(): AccountActions {
  const value = useContext(AccountContext);
  if (!value) throw new Error('useAccount needs an AccountProvider above it');
  return value;
}
