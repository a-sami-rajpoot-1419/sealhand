import { useEffect, useRef } from 'react';
import {
  createBrowserRouter,
  Link,
  Outlet,
  type RouteObject,
  RouterProvider,
  ScrollRestoration,
  useLocation,
} from 'react-router';
import { SiteHeader } from '@/components/site-header';
import { AccountLayout } from '@/features/account/account-layout';
import { AccountProvider } from '@/features/account/account-provider';
import { HomePage } from '@/pages/home';
import { CrashPage, NotFoundPage } from '@/pages/problem';

/** A new page loads without a browser navigation, so screen readers are told by moving focus. */
function useFocusOnNavigation() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    // A page that already placed focus itself knows better.
    if (!main.current?.contains(document.activeElement)) {
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname]);
  return main;
}

function Layout() {
  const main = useFocusOnNavigation();
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main ref={main} id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Outlet />
      </main>
      <footer className="border-t border-deep-border bg-deep text-deep-muted">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-8 text-sm sm:px-8">
          <p>Sealhand is in development and has not been audited by an outside party yet.</p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3">
            <Link to="/lock" className="underline-offset-4 hover:underline">
              Lock without sending
            </Link>
            <Link to="/receipts" className="underline-offset-4 hover:underline">
              Check a receipt
            </Link>
            <Link to="/without-sealhand" className="underline-offset-4 hover:underline">
              Open files without us
            </Link>
            <Link to="/report" className="underline-offset-4 hover:underline">
              Report a file
            </Link>
            <a href="/#how-it-works" className="underline-offset-4 hover:underline">
              How it works
            </a>
          </nav>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}

const pages: RouteObject[] = [
  { index: true, element: <HomePage /> },
  {
    path: 's/:shareId',
    lazy: async () => ({ Component: (await import('@/pages/receive')).ReceivePage }),
  },
  {
    path: 'to/:inboxId',
    lazy: async () => ({ Component: (await import('@/pages/inbox-send')).InboxSendPage }),
  },
  {
    path: 'receipts',
    lazy: async () => ({ Component: (await import('@/pages/receipts')).ReceiptsPage }),
  },
  {
    path: 'without-sealhand',
    lazy: async () => ({
      Component: (await import('@/pages/without-sealhand')).WithoutSealhandPage,
    }),
  },
  {
    path: 'report',
    lazy: async () => ({ Component: (await import('@/pages/report')).ReportPage }),
  },
  { path: 'lock', lazy: async () => ({ Component: (await import('@/pages/local')).LocalPage }) },
  {
    path: 'sign-up',
    lazy: async () => ({ Component: (await import('@/pages/sign-up')).SignUpPage }),
  },
  {
    path: 'sign-in',
    lazy: async () => ({ Component: (await import('@/pages/sign-in')).SignInPage }),
  },
  {
    path: 'recover',
    lazy: async () => ({ Component: (await import('@/pages/recover')).RecoverPage }),
  },
  {
    path: 'account',
    element: <AccountLayout />,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('@/pages/account')).AccountPage }),
      },
      {
        path: 'inbox',
        lazy: async () => ({ Component: (await import('@/pages/inbox')).InboxPage }),
      },
      {
        path: 'payment',
        lazy: async () => ({ Component: (await import('@/pages/payment')).PaymentPage }),
      },
      {
        path: 'settings',
        lazy: async () => ({ Component: (await import('@/pages/settings')).SettingsPage }),
      },
    ],
  },
  {
    path: 'account-deleted',
    lazy: async () => ({
      Component: (await import('@/pages/account-deleted')).AccountDeletedPage,
    }),
  },
  { path: '*', element: <NotFoundPage /> },
];

const router = createBrowserRouter([
  {
    element: <Layout />,
    // Nothing to show while the first page's code loads. It is small and same-origin.
    hydrateFallbackElement: <></>,
    children: [{ errorElement: <CrashPage />, children: pages }],
  },
]);

export function App() {
  return (
    <AccountProvider>
      <RouterProvider router={router} />
    </AccountProvider>
  );
}
