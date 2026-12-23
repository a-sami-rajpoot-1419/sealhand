import { useEffect, useRef } from 'react';
import { Outlet, type RouteObject, ScrollRestoration, useLocation } from 'react-router';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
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
      <SiteFooter />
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
    path: 'benchmarks',
    lazy: async () => ({ Component: (await import('@/pages/benchmarks')).BenchmarksPage }),
  },
  { path: 'about', lazy: async () => ({ Component: (await import('@/pages/about')).AboutPage }) },
  {
    path: 'report',
    lazy: async () => ({ Component: (await import('@/pages/report')).ReportPage }),
  },
  { path: 'help', lazy: async () => ({ Component: (await import('@/pages/help')).HelpPage }) },
  {
    path: 'help/:slug',
    lazy: async () => ({ Component: (await import('@/pages/help')).HelpArticlePage }),
  },
  { path: 'legal', lazy: async () => ({ Component: (await import('@/pages/legal')).LegalPage }) },
  {
    path: 'legal/:id',
    lazy: async () => ({ Component: (await import('@/pages/legal')).LegalDocumentPage }),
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
    lazy: async () => ({
      Component: (await import('@/features/account/account-layout')).AccountLayout,
    }),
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

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    // Nothing to show while the first page's code loads. It is small and same-origin.
    hydrateFallbackElement: <></>,
    children: [{ errorElement: <CrashPage />, children: pages }],
  },
];
