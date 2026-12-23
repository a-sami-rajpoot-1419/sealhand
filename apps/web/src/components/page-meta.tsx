import { type PageInfo, PAGES } from '@/content/pages';
import { SITE } from '@/content/site';

type PageMetaProps =
  /** A page that is the same for everyone. Listed in content/pages.ts unless it brings its info. */
  | { path: string; info?: PageInfo; title?: never }
  /** A page that belongs to one person or one link. Never shown in search results. */
  | { title: string; path?: never; info?: never };

/** React moves these into the document head. */
export function PageMeta({ path, info, title }: PageMetaProps) {
  const page = info ?? (path === undefined ? undefined : PAGES[path]);
  if (path === undefined || !page) {
    return (
      <>
        <title>{`${title ?? 'Page'} | Sealhand`}</title>
        <meta name="robots" content="noindex" />
      </>
    );
  }
  const full = path === '/' ? page.title : `${page.title} | Sealhand`;
  const url = SITE.origin + path;
  return (
    <>
      <title>{full}</title>
      <meta name="description" content={page.description} />
      {page.indexed === false && <meta name="robots" content="noindex" />}
      <link rel="canonical" href={url} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="Sealhand" />
      <meta property="og:title" content={page.title} />
      <meta property="og:description" content={page.description} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={`${SITE.origin}/social.png`} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta
        property="og:image:alt"
        content="Sealhand: send files only they can open, with a red wax seal"
      />
      <meta name="twitter:card" content="summary_large_image" />
    </>
  );
}
