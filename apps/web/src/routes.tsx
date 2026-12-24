import { useEffect, useRef } from 'react';
import { Outlet, type RouteObject, ScrollRestoration, useLocation } from 'react-router';
import { LoadingSign } from '@/components/loading-sign';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { IdleGuard } from '@/features/account/idle-guard';
import { lazyPage } from '@/lib/load-page';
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
      <LoadingSign />
      <IdleGuard />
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
    lazy: lazyPage(() => import('@/pages/receive'), 'ReceivePage'),
  },
  {
    path: 'to/:inboxId',
    lazy: lazyPage(() => import('@/pages/inbox-send'), 'InboxSendPage'),
  },
  {
    path: 'receipts',
    lazy: lazyPage(() => import('@/pages/receipts'), 'ReceiptsPage'),
  },
  {
    path: 'without-sealhand',
    lazy: lazyPage(() => import('@/pages/without-sealhand'), 'WithoutSealhandPage'),
  },
  {
    path: 'benchmarks',
    lazy: lazyPage(() => import('@/pages/benchmarks'), 'BenchmarksPage'),
  },
  { path: 'about', lazy: lazyPage(() => import('@/pages/about'), 'AboutPage') },
  {
    path: 'report',
    lazy: lazyPage(() => import('@/pages/report'), 'ReportPage'),
  },
  { path: 'help', lazy: lazyPage(() => import('@/pages/help'), 'HelpPage') },
  {
    path: 'help/:slug',
    lazy: lazyPage(() => import('@/pages/help'), 'HelpArticlePage'),
  },
  { path: 'legal', lazy: lazyPage(() => import('@/pages/legal'), 'LegalPage') },
  {
    path: 'legal/:id',
    lazy: lazyPage(() => import('@/pages/legal'), 'LegalDocumentPage'),
  },
  { path: 'lock', lazy: lazyPage(() => import('@/pages/local'), 'LocalPage') },
  {
    path: 'sign-up',
    lazy: lazyPage(() => import('@/pages/sign-up'), 'SignUpPage'),
  },
  {
    path: 'sign-in',
    lazy: lazyPage(() => import('@/pages/sign-in'), 'SignInPage'),
  },
  {
    path: 'recover',
    lazy: lazyPage(() => import('@/pages/recover'), 'RecoverPage'),
  },
  {
    path: 'account',
    lazy: lazyPage(() => import('@/features/account/account-layout'), 'AccountLayout'),
    children: [
      {
        index: true,
        lazy: lazyPage(() => import('@/pages/overview'), 'OverviewPage'),
      },
      {
        path: 'send',
        lazy: lazyPage(() => import('@/pages/send'), 'SendPage'),
      },
      {
        path: 'sent',
        lazy: lazyPage(() => import('@/pages/sent'), 'SentPage'),
      },
      {
        path: 'inbox',
        lazy: lazyPage(() => import('@/pages/inbox'), 'InboxPage'),
      },
      {
        path: 'payment',
        lazy: lazyPage(() => import('@/pages/payment'), 'PaymentPage'),
      },
      {
        path: 'settings',
        lazy: lazyPage(() => import('@/pages/settings'), 'SettingsPage'),
      },
    ],
  },
  {
    path: 'review',
    lazy: lazyPage(() => import('@/pages/review'), 'ReviewPage'),
  },
  {
    path: 'account-deleted',
    lazy: lazyPage(() => import('@/pages/account-deleted'), 'AccountDeletedPage'),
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
