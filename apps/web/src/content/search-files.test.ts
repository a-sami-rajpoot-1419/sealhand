import { expect, it } from 'vitest';
import { LEGAL_VERSIONS } from '@sealhand/shared';
import { PAGES } from '@/prerender';
import { HELP } from './help';
import { LEGAL } from './legal';
import { llms, llmsFull, sitemap } from './search-files';
import { SITE } from './site';

const indexed = Object.entries(PAGES)
  .filter(([, info]) => info.indexed !== false)
  .map(([path]) => SITE.origin + path);
const linksIn = (text: string): string[] =>
  [...text.matchAll(/\]\(([^)]+)\)/g)].map(([, link = '']) => link);

it('the sitemap lists exactly the pages meant for search, with dates only where they are known', () => {
  const xml = sitemap(PAGES);
  expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url)).toEqual(indexed);
  expect(xml).not.toContain('/sign-in');
  expect(xml.match(/<lastmod>/g)).toHaveLength(LEGAL.length);
  expect(xml).toContain(
    `<loc>${SITE.origin}/legal/privacy</loc><lastmod>${LEGAL_VERSIONS.privacy}</lastmod>`,
  );
});

it('llms.txt lists each of those pages once', () => {
  const links = linksIn(llms(PAGES));
  for (const url of indexed)
    expect(
      links.filter((link) => link === url),
      url,
    ).toHaveLength(1);
  expect(links).toHaveLength(indexed.length + 2);
});

it('llms-full.txt has every question and every legal section', () => {
  const text = llmsFull(PAGES);
  for (const { title, questions } of HELP) {
    expect(text).toContain(`\n## ${title}\n`);
    for (const { q } of questions) expect(text).toContain(`\n### ${q}\n`);
  }
  for (const { sections } of LEGAL) {
    for (const { title } of sections) expect(text).toContain(`\n### ${title}\n`);
  }
});

it('neither has a link that only works inside the site, or a detail left to fill in', () => {
  for (const text of [llms(PAGES), llmsFull(PAGES)]) {
    for (const link of linksIn(text)) expect(link).toMatch(/^(https:\/\/|mailto:)/);
    expect(text).not.toMatch(/\{\w+\}/);
    expect(text).not.toContain('undefined');
  }
});
