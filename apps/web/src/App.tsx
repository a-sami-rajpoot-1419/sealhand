import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from 'react-router';
import { SiteHeader } from '@/components/site-header';
import { HomePage } from '@/pages/home';

export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-deep-border bg-deep">
        <p className="mx-auto max-w-6xl px-5 py-8 text-sm text-deep-muted sm:px-8">
          Sealhand is in development and has not been audited by an outside party yet.
        </p>
      </footer>
      <ScrollRestoration />
    </div>
  );
}

const router = createBrowserRouter([
  { element: <Layout />, children: [{ index: true, element: <HomePage /> }] },
]);

export function App() {
  return <RouterProvider router={router} />;
}
