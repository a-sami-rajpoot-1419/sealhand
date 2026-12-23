import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const THEME = fileURLToPath(new URL('./src/theme.inline.js', import.meta.url));

// In the page itself, so that it needs no request. scripts/prerender.ts adds its hash to the policy.
const themeScript = {
  name: 'theme-script',
  transformIndexHtml: (html: string) =>
    html.replace('<!--theme-->', () => `<script>${readFileSync(THEME, 'utf8')}</script>`),
};

export default defineConfig({
  plugins: [react(), tailwindcss(), themeScript],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Proxying keeps the browser on one origin, exactly as in production.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:8787' } },
  // Inlined assets would need a looser content security policy.
  build: { target: 'es2024', assetsInlineLimit: 0 },
  // The build runs the pages once in Node, which cannot load the TypeScript of our own packages.
  ssr: { noExternal: true },
  test: { environment: 'jsdom' },
});
