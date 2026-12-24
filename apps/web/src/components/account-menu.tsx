import { ChevronDown, LogOut } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAccount } from '@/features/account/account-context';
import { useTask } from '@/hooks/use-task';

const LINKS = [
  { to: '/account', label: 'Overview' },
  { to: '/account/sent', label: 'Sent files' },
  { to: '/account/inbox', label: 'Inbox' },
  { to: '/account/settings', label: 'Settings' },
];

const ITEM = 'block w-full rounded-md px-3 py-2.5 text-left hover:bg-secondary';

/** The account's pages and the way out, from everywhere on the site. */
export function AccountMenu() {
  const { email, profile, signOut } = useAccount();
  const { key } = useLocation();
  const id = useId();
  /** The page it was opened on, so that going to another page closes it. */
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === key;
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { busy, error, run } = useTask();

  useEffect(() => {
    if (!open) return;
    const outside = ({ target }: Event): void => {
      if (target instanceof Node && !box.current?.contains(target)) setOpenOn(null);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpenOn(null);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        className="flex h-11 max-w-44 items-center gap-1.5 rounded-md px-3 text-base font-medium hover:bg-field-foreground/12"
        onClick={() => {
          setOpenOn(open ? null : key);
        }}
      >
        <span className="truncate">{profile ? profile.first : 'My account'}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      </button>
      <div
        id={id}
        hidden={!open}
        className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border bg-card p-2 text-card-foreground shadow-sheet"
      >
        <p className="truncate px-3 pb-2 pt-1 text-sm text-muted-foreground">{email}</p>
        {LINKS.map(({ to, label }) => (
          <Link key={to} to={to} className={ITEM}>
            {label}
          </Link>
        ))}
        <button
          type="button"
          disabled={busy}
          className={`${ITEM} mt-1 flex items-center gap-2 border-t font-medium`}
          onClick={() => void run(signOut)}
        >
          <LogOut aria-hidden className="size-4" />
          {busy ? 'Signing out' : 'Sign out'}
        </button>
        {error && (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
