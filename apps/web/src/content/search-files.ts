/** The files that search engines and AI assistants read. Everything in them comes from the site's own texts. */
import { LEGAL_VERSIONS } from '@sealhand/shared';
import { HELP } from './help';
import { type Block, LEGAL } from './legal';
import type { PageInfo } from './pages';
import { fillIn, OPERATOR, SITE } from './site';

type Pages = Readonly<Record<string, PageInfo>>;

const listed = (pages: Pages): [path: string, info: PageInfo][] =>
  Object.entries(pages).filter(([, info]) => info.indexed !== false);

/** Outside the site, a link needs the whole address. */
const plain = (text: string): string =>
  fillIn(text.replaceAll(/\]\((\/[^)]*)\)/g, `](${SITE.origin}$1)`));

const blocks = (body: readonly Block[]): string =>
  body
    .map((block) =>
      typeof block === 'string' ? plain(block) : block.map((item) => `- ${plain(item)}`).join('\n'),
    )
    .join('\n\n');

/** Only legal texts have a date that is known to be right, and a wrong one is worse than none. */
export function sitemap(pages: Pages): string {
  const changed = new Map(LEGAL.map(({ id }) => [`/legal/${id}`, LEGAL_VERSIONS[id]]));
  const rows = listed(pages).map(([path]) => {
    const date = changed.get(path);
    return `  <url><loc>${SITE.origin}${path}</loc>${date ? `<lastmod>${date}</lastmod>` : ''}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rows.join('\n')}
</urlset>
`;
}

const intro = (pages: Pages): string => `# Sealhand

> ${pages['/']?.description ?? ''}

Sealhand is run by ${OPERATOR.name}, an independent developer in ${OPERATOR.country}. Its code is public under the Apache-2.0 licence. No outside party has audited it.
`;

/** A short map of the site, in the form described on llmstxt.org. */
export function llms(pages: Pages): string {
  const row = ([path, info]: [string, PageInfo]): string =>
    `- [${info.title}](${SITE.origin}${path}): ${plain(info.description)}`;
  const below = (section: string): string =>
    listed(pages)
      .filter(([path]) => path.startsWith(section))
      .map(row)
      .join('\n');
  const others = listed(pages).filter(([path]) => !/^\/(help|legal)\//.test(path));
  return `${intro(pages)}
## Questions and answers

${below('/help/')}

## Pages

${others.map(row).join('\n')}

## Rules and policies

${below('/legal/')}

## Optional

- [All help and legal texts in one file](${SITE.origin}/llms-full.txt)
- [Source code](${SITE.source}): with the encryption specification, threat model and security review in its docs folder
`;
}

/** Every help and legal text in full. */
export function llmsFull(pages: Pages): string {
  const help = HELP.map(
    ({ slug, title, summary, questions }) => `## ${title}

Source: ${SITE.origin}/help/${slug}

${plain(summary)}

${questions.map(({ q, a }) => `### ${q}\n\n${blocks(a)}`).join('\n\n')}
`,
  );
  const legal = LEGAL.map(
    ({ id, title, summary, sections }) => `## ${title}

Source: ${SITE.origin}/legal/${id}
Version: ${LEGAL_VERSIONS[id]}

${plain(summary)}

${sections.map((section) => `### ${section.title}\n\n${blocks(section.body)}`).join('\n\n')}
`,
  );
  return [intro(pages), ...help, ...legal].join('\n');
}
