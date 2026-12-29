import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { type Browser, manifest } from './manifest.ts';
import packageJson from './package.json' with { type: 'json' };
import { SITE } from '../web/src/content/site.ts';

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/** `mode` is the browser. The tests set another site, which never ends up in a package. */
export default defineConfig(({ mode }) => {
  const browser: Browser = mode === 'firefox' ? 'firefox' : 'chromium';
  const site = process.env.SEALHAND_SITE ?? SITE.origin;
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'extension-files',
        // Before the page is drawn, so that nobody sees a flash of the wrong colours. A file of its
        // own, because extensions may not have scripts inside a page.
        transformIndexHtml: () => [{ tag: 'script', attrs: { src: '/theme.js' } }],
        generateBundle() {
          const file = (fileName: string, source: string): void => {
            this.emitFile({ type: 'asset', fileName, source });
          };
          file('theme.js', readFileSync(path('../web/src/theme.inline.js'), 'utf8'));
          const content = manifest(browser, site, packageJson.version);
          file('manifest.json', `${JSON.stringify(content, null, 2)}\n`);
        },
      },
    ],
    define: { __SITE__: JSON.stringify(site), __BROWSER__: JSON.stringify(browser) },
    resolve: {
      alias: [
        { find: '@/lib/platform', replacement: path('./src/platform.ts') },
        { find: '@/components/page-link', replacement: path('./src/page-link.tsx') },
        { find: /^@\//, replacement: path('../web/src/') },
      ],
      dedupe: ['react', 'react-dom'],
    },
    build: {
      target: 'es2024',
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      emptyOutDir: true,
      rolldownOptions: {
        input: { app: path('./app.html'), background: path('./src/background.ts') },
        output: {
          entryFileNames: ({ name }) =>
            name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
        },
      },
    },
    test: { environment: 'jsdom' },
  };
});
