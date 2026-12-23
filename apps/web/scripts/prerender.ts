/** Runs after both builds. Writes every public page as finished HTML, and what search engines read. */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const built = join(root, 'node_modules/.prerender');
const { PAGES, SITE, OPERATOR, render, structuredData } = (await import(
  pathToFileURL(join(built, 'prerender.js')).href
)) as typeof import('../src/prerender.tsx');

const save = async (file: string, text: string): Promise<void> => {
  const path = join(dist, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

const template = await readFile(join(dist, 'index.html'), 'utf8');
const font = (await readdir(join(dist, 'assets'))).find((name) =>
  /^instrument-sans-latin-wdth-normal-.*\.woff2$/.test(name),
);
if (!font) throw new Error('The main font is missing from the build');
const preload = `<link rel="preload" href="/assets/${font}" as="font" type="font/woff2" crossorigin>`;

const inline = /<script>([\s\S]*?)<\/script>/.exec(template)?.[1];
if (!inline) throw new Error('The theme script is missing from the page');
const hash = createHash('sha256').update(inline).digest('base64');
const headers = await readFile(join(dist, '_headers'), 'utf8');
await save(
  '_headers',
  headers.replace('{theme}', () => `'sha256-${hash}'`),
);

/** The content is already in these pages, so the styles and the font should arrive before scripts. */
const finishedTemplate = template.replace(
  /<(script type="module"|link rel="modulepreload")/g,
  '<$1 fetchpriority="low"',
);

const page = (head: string, body: string): string =>
  (body ? finishedTemplate : template)
    .replace('<!--head-->', () => preload + head)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);

/** React puts what belongs in the head before the page itself. */
const LEADING_HEAD = /^(?:<title>[^<]*<\/title>|<(?:meta|link)\b[^>]*>)+/;

async function finished(path: string): Promise<string> {
  const html = await render(path);
  const head = LEADING_HEAD.exec(html)?.[0] ?? '';
  const body = html.slice(head.length);
  if (!head.includes('<title>') || /<title>|<meta\b/.test(body)) {
    throw new Error(`${path} has its title or description in the wrong place`);
  }
  const graph = structuredData(path);
  const data = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
  // "<" could end the script element early.
  const script = `<script type="application/ld+json">${data.replaceAll('<', '\\u003c')}</script>`;
  return page(head + (graph.length > 0 ? script : ''), body);
}

for (const path of Object.keys(PAGES)) {
  await save(path === '/' ? 'index.html' : `${path.slice(1)}.html`, await finished(path));
}
await save('404.html', await finished('/no-such-page'));
// For pages that belong to one person or one link. public/_redirects says which.
await save('app.html', page('<meta name="robots" content="noindex">', ''));

const indexed = Object.entries(PAGES).filter(([, info]) => info.indexed !== false);
await save(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexed.map(([path]) => `  <url><loc>${SITE.origin}${path}</loc></url>`).join('\n')}
</urlset>
`,
);
await save('robots.txt', `User-agent: *\nDisallow: /api/\n\nSitemap: ${SITE.origin}/sitemap.xml\n`);
await save(
  '.well-known/security.txt',
  `Contact: mailto:${OPERATOR.email}
Expires: ${SITE.securityContactExpires}
Policy: ${SITE.origin}/legal/security
Canonical: ${SITE.origin}/.well-known/security.txt
Preferred-Languages: en
`,
);
await rm(built, { recursive: true });
process.stdout.write(`${Object.keys(PAGES).length} pages written\n`);
