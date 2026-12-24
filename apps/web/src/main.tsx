import { createRoot, hydrateRoot } from 'react-dom/client';
import { createBrowserRouter, matchRoutes, RouterProvider } from 'react-router';
import { App } from './app.tsx';
import { loadOtherPages } from './lib/load-page.ts';
import { routes } from './routes.tsx';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

/** Loads the code of a page that is already on screen, which React needs before it can take over. */
async function loadPage(): Promise<boolean> {
  try {
    for (const { route } of matchRoutes(routes, window.location) ?? []) {
      if (typeof route.lazy !== 'function') continue;
      Object.assign(route, await route.lazy(), { lazy: undefined });
    }
    return true;
  } catch (error) {
    // eslint-disable-next-line no-console -- otherwise there would be no trace of the reason
    console.warn('Could not load this page', error);
    return false;
  }
}

const app = (
  <App>
    <RouterProvider router={createBrowserRouter(routes)} />
  </App>
);
// Without its code the page would stay switched off. Drawn from the start, the router tries once more
// and otherwise says what is wrong.
if (root.hasChildNodes() && (await loadPage())) hydrateRoot(root, app);
else createRoot(root).render(app);

/** Registers the helper that keeps pages for a bad connection, once this page has everything it needs. */
function prepareForBadConnections(): void {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/download-worker.js').catch((error: unknown) => {
      // eslint-disable-next-line no-console -- the site works without it, for example in private windows
      console.warn('Pages are not kept for a bad connection', error);
    });
  }
  void loadOtherPages();
}
if (import.meta.env.PROD) {
  const whenIdle = (): void => {
    setTimeout(prepareForBadConnections, 1500);
  };
  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle, { once: true });
}
