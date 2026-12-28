/** Used only while building. Turns one page into finished HTML. */
import { renderToString } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router';
import { HELP } from '@/content/help';
import { LEGAL } from '@/content/legal';
import { type PageInfo, PAGES as FIXED } from '@/content/pages';
import { hasPlaceholders, OPERATOR, PROFILES, SITE } from '@/content/site';
import { LEGAL_VERSIONS } from '@sealhand/shared';
import { App } from './app';
import { routes } from './routes';

export { llms, llmsFull, sitemap } from '@/content/search-files';
export { SITE, OPERATOR };

export const PAGES: Record<string, PageInfo> = {
  ...FIXED,
  ...Object.fromEntries(
    HELP.map(({ slug, title, summary }) => [`/help/${slug}`, { title, description: summary }]),
  ),
  ...Object.fromEntries(
    LEGAL.map(({ id, title, summary }) => [`/legal/${id}`, { title, description: summary }]),
  ),
};

export async function render(path: string): Promise<string> {
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request(new URL(path, SITE.origin)));
  if (context instanceof Response) throw new Error(`${path} redirects`);
  if (context.errors) throw new Error(`${path} failed`, { cause: context.errors });
  const html = renderToString(
    <App>
      <StaticRouterProvider
        router={createStaticRouter(handler.dataRoutes, context)}
        context={context}
        hydrate={false}
      />
    </App>,
  );
  // Our content policy blocks these, and the library that writes them sets them again by script.
  return html.replace(/ style="[^"]*"/g, '');
}

const withoutLinks = (text: string): string => text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

/** Facts about a page for search and answer engines, in the vocabulary of schema.org. */
export function structuredData(path: string): object[] {
  const url = SITE.origin + path;
  const page = PAGES[path];
  if (!page) return [];
  const home = { '@id': `${SITE.origin}/#site` };
  const trail = (section: string, label: string) => ({
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: label, item: SITE.origin + section },
      { '@type': 'ListItem', position: 2, name: page.title, item: url },
    ],
  });
  if (path === '/') {
    return [
      { '@type': 'WebSite', ...home, name: 'Sealhand', url, inLanguage: 'en' },
      {
        '@type': 'WebApplication',
        name: 'Sealhand',
        url,
        description: page.description,
        applicationCategory: 'SecurityApplication',
        operatingSystem: 'Any, in a web browser',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        isAccessibleForFree: true,
        ...(!hasPlaceholders && {
          publisher: {
            '@type': 'Person',
            name: OPERATOR.name,
            sameAs: PROFILES.map((profile) => profile.url),
          },
        }),
      },
    ];
  }
  const article = HELP.find(({ slug }) => path === `/help/${slug}`);
  if (article) {
    const answer = (blocks: readonly (string | readonly string[])[]) =>
      withoutLinks(blocks.flat().join(' ')).replace('{email}', OPERATOR.email);
    return [
      {
        '@type': 'FAQPage',
        url,
        isPartOf: home,
        mainEntity: [{ q: article.title, a: [article.summary] }, ...article.questions].map(
          ({ q, a }) => ({
            '@type': 'Question',
            name: q,
            acceptedAnswer: { '@type': 'Answer', text: answer(a) },
          }),
        ),
      },
      trail('/help', 'Help'),
    ];
  }
  const legal = LEGAL.find(({ id }) => path === `/legal/${id}`);
  if (legal) {
    return [
      {
        '@type': 'WebPage',
        url,
        name: page.title,
        isPartOf: home,
        dateModified: LEGAL_VERSIONS[legal.id],
      },
      trail('/legal', 'Legal'),
    ];
  }
  return [{ '@type': 'WebPage', url, name: page.title, isPartOf: home }];
}
