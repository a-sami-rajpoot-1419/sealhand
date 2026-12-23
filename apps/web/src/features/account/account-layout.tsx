import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useAccount } from './account-context';
import { TermsNotice } from './terms-notice';

const TABS = [
  { to: '/account', label: 'Sent files' },
  { to: '/account/inbox', label: 'Inbox' },
  { to: '/account/settings', label: 'Settings' },
];

/** Everything under here needs a signed-in visitor. The server checks again on every request. */
export function AccountLayout() {
  const { status } = useAccount();
  const { pathname } = useLocation();

  if (status === 'checking') {
    return (
      <p
        role="status"
        className="mx-auto w-full max-w-4xl px-5 py-16 text-muted-foreground sm:px-8"
      >
        Loading your account
      </p>
    );
  }
  if (status === 'out') return <Navigate to="/sign-in" replace state={{ from: pathname }} />;

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pb-24 pt-8 sm:px-8">
      <nav aria-label="Account" className="flex gap-6 border-b">
        {TABS.map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            end
            className="-mb-px border-b-4 border-transparent py-3 font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-highlight aria-[current=page]:text-foreground"
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <TermsNotice />
      <Outlet />
    </div>
  );
}
