import { type ReactNode, StrictMode } from 'react';
import { AccountProvider } from '@/features/account/account-provider';

/** Shared by the browser and the build, because both must produce the same page. */
export function App({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <AccountProvider>{children}</AccountProvider>
    </StrictMode>
  );
}
