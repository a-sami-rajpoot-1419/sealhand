import { useSyncExternalStore } from 'react';

const never = () => () => undefined;

/** False in finished HTML until React has taken it over, and true everywhere else. */
export const useHydrated = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
