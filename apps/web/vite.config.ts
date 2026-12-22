import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Proxying keeps the browser on one origin, exactly as in production.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:8787' } },
  // Inlined assets would need a looser content security policy.
  build: { target: 'es2024', assetsInlineLimit: 0 },
  test: { environment: 'jsdom' },
});
