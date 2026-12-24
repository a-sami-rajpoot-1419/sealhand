import { Moon, Sun } from 'lucide-react';
import { Link } from 'react-router';
import { Seal } from '@/components/seal';
import { Button } from '@/components/ui/button';
import { BRAND_SEED } from '@/lib/seal';
import { useAccount } from '@/features/account/account-context';
import { useTheme } from '@/lib/theme';

export function SiteHeader() {
  const { theme, toggle } = useTheme();
  const { status } = useAccount();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <header className="on-field bg-field text-field-foreground">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded-md focus:bg-card focus:text-foreground focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <Link to="/" className="flex items-center gap-2.5 rounded-md text-xl font-semibold">
          <Seal seed={BRAND_SEED} className="size-9" />
          <span className="tracking-tight">Sealhand</span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
          <Link
            to="/help"
            className="hidden rounded-md px-3 py-2 text-base text-field-muted hover:text-field-foreground sm:block"
          >
            Help
          </Link>
          <Link
            to="/lock"
            className="hidden rounded-md px-3 py-2 text-base text-field-muted hover:text-field-foreground md:block"
          >
            Lock a file
          </Link>
          <Link
            to="/benchmarks"
            className="hidden rounded-md px-3 py-2 text-base text-field-muted hover:text-field-foreground lg:block"
          >
            Benchmarks
          </Link>
          {status === 'in' && (
            <Link to="/account" className="rounded-md px-3 py-2 text-base font-medium">
              My files
            </Link>
          )}
          {status === 'out' && (
            <Link to="/sign-in" className="rounded-md px-3 py-2 text-base font-medium">
              Sign in
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-field-foreground/12 hover:text-field-foreground"
            onClick={toggle}
            aria-label={`Use ${next} colours`}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </nav>
      </div>
    </header>
  );
}
