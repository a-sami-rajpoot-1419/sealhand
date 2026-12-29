/** Takes the place of apps/web/src/components/page-link.tsx. */
import type { ComponentProps } from 'react';
import { siteOrigin } from '@/lib/platform';

type PageLinkProps = Omit<ComponentProps<'a'>, 'href' | 'target' | 'rel'> & { to: string };

/** Pages of the site open in a new tab. The home page is where people send, and that is here too. */
export function PageLink({ to, children, ...props }: PageLinkProps) {
  const target = to === '/' ? { href: '/app.html' } : { href: siteOrigin() + to, target: '_blank' };
  return (
    <a {...props} {...target} rel="noreferrer">
      {children}
    </a>
  );
}
