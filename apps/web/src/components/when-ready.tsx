import type { ReactNode } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';

/**
 * Keeps controls disabled until the page's code has loaded. On a slow connection the page is
 * visible before that, and anything typed or pressed would be lost.
 */
export function WhenReady({ children }: { children: ReactNode }) {
  return (
    <fieldset disabled={!useHydrated()} className="when-ready min-w-0">
      {children}
    </fieldset>
  );
}
