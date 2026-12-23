import { Link } from 'react-router';
import { SITE } from '@/content/site';

const GROUPS = [
  {
    title: 'Use it',
    links: [
      ['/lock', 'Lock without sending'],
      ['/receipts', 'Check a receipt'],
      ['/without-sealhand', 'Open files without us'],
    ],
  },
  {
    title: 'Help',
    links: [
      ['/help', 'All questions'],
      ['/help/encryption', 'Who can see your files'],
      ['/report', 'Report a file'],
    ],
  },
  {
    title: 'Legal',
    links: [
      ['/legal/terms', 'Terms'],
      ['/legal/privacy', 'Privacy'],
      ['/legal/cookies', 'Cookies'],
      ['/legal', 'All documents'],
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-deep-border bg-deep text-deep-foreground">
      <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
        <nav aria-label="Footer" className="grid gap-x-8 gap-y-10 sm:grid-cols-3">
          {GROUPS.map(({ title, links }) => (
            <div key={title}>
              <h2 className="font-semibold">{title}</h2>
              <ul className="mt-2">
                {links.map(([to, label]) => (
                  <li key={to}>
                    <Link
                      to={to}
                      className="inline-block py-1.5 text-deep-muted underline-offset-4 hover:underline"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <p className="mt-10 text-sm text-deep-muted">
          Sealhand is in development and has not been audited by an outside party yet. The{' '}
          <a href={SITE.source} rel="noreferrer" className="underline underline-offset-4">
            source code
          </a>{' '}
          is public.
        </p>
      </div>
    </footer>
  );
}
