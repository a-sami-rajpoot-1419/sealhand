import { sitePattern } from './src/site-pattern.ts';

export type Browser = 'chromium' | 'firefox';

export function manifest(browser: Browser, site: string, version: string): object {
  const pattern = sitePattern(site);
  const icons = { 16: 'icon-16.png', 32: 'icon-32.png', 48: 'icon-48.png', 128: 'icon-128.png' };
  return {
    manifest_version: 3,
    name: 'Sealhand',
    version,
    description: 'Send files and texts that only the right person can open. Locked on your device.',
    homepage_url: site,
    icons,
    action: { default_title: 'Open Sealhand', default_icon: icons },
    background: {
      type: 'module',
      ...(browser === 'firefox'
        ? { scripts: ['background.js'] }
        : { service_worker: 'background.js' }),
    },
    // `storage` is only used in memory, to carry a selected text to our page.
    permissions: ['contextMenus', 'storage'],
    host_permissions: [`${pattern}/*`],
    content_security_policy: {
      extension_pages: [
        "default-src 'none'",
        // The password hashing is WebAssembly. No script can come from anywhere else.
        "script-src 'self' 'wasm-unsafe-eval'",
        "worker-src 'self'",
        "style-src 'self'",
        "font-src 'self'",
        "img-src 'self'",
        `connect-src ${site}`,
        "form-action 'none'",
        "base-uri 'none'",
        "object-src 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'extension@sealhand.abdulsamibinanwar.workers.dev',
              strict_min_version: '140.0',
              // What people send may be a message or a text from a page. It leaves the device
              // encrypted, and still counts.
              data_collection_permissions: {
                required: ['personalCommunications', 'websiteContent'],
              },
            },
          },
        }
      : { minimum_chrome_version: '126', incognito: 'split' }),
  };
}
