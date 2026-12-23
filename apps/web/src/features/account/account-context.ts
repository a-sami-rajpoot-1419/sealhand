import { createContext, useContext } from 'react';
import type { OpenAccount } from './account-actions';

export interface AccountState {
  /** `checking` while asking the server whether the session cookie still works. */
  status: 'checking' | 'out' | 'in';
  email: string | null;
  /** Null when signed in but not unlocked, which happens after the page is reloaded. */
  account: OpenAccount | null;
}

export interface AccountActions extends AccountState {
  enter: (email: string, account: OpenAccount) => void;
  signOut: () => Promise<void>;
  /** Forgets the session after the server has ended it. */
  expire: () => void;
}

export const AccountContext = createContext<AccountActions | null>(null);

export function useAccount(): AccountActions {
  const value = useContext(AccountContext);
  if (!value) throw new Error('useAccount needs an AccountProvider above it');
  return value;
}
