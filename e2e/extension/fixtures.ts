import { fileURLToPath } from 'node:url';
import { type BrowserContext, chromium, type Page, type Worker } from '@playwright/test';
import { expect, test as base } from '../browser/fixtures.ts';

/** Built by `pnpm test:extension`. It talks to the local site, unlike the packages for the stores. */
export const built = (browser: 'chromium' | 'firefox'): string =>
  fileURLToPath(new URL(`../../apps/extension/dist-test/${browser}`, import.meta.url));

export interface Extension {
  context: BrowserContext;
  background: Worker;
  /** The extension's page, as the toolbar button opens it. */
  page: Page;
  /** Does what happens after a choice in the right-click menu. The menu itself is not a page. */
  choose: (info: Partial<chrome.contextMenus.OnClickData>) => Promise<Page>;
}

export const test = base.extend<{ extension: Extension }>({
  extension: async ({ extraHTTPHeaders, problems }, use, testInfo) => {
    const path = built('chromium');
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      // The full browser. The small headless one has no extensions.
      channel: process.env.EXTENSION_BROWSER ?? 'chromium',
      viewport: { width: 1280, height: 800 },
      ...(extraHTTPHeaders && { extraHTTPHeaders }),
      args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
    });
    context.on('page', (page) => {
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        const text = message.text();
        if (message.type() === 'error' && !/Failed to load resource/.test(text))
          problems.push(text);
      });
    });
    const background = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const opens = async (action: () => Promise<unknown>): Promise<Page> => {
      const [page] = await Promise.all([context.waitForEvent('page'), action()]);
      await page.waitForLoadState();
      return page;
    };
    const page = await opens(() =>
      background.evaluate(() => {
        // Chromium has this on every event, but does not document it.
        (chrome.action.onClicked as unknown as { dispatch: () => void }).dispatch();
      }),
    );
    await use({
      context,
      background,
      page,
      choose: (info) =>
        opens(() =>
          background.evaluate((data) => {
            const event = chrome.contextMenus.onClicked as unknown as {
              dispatch: (info: unknown) => void;
            };
            event.dispatch(data);
          }, info),
        ),
    });
    await context.close();
  },
});

export { expect };
