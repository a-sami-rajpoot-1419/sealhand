import { useParams } from 'react-router';
import { Article, LinkList } from '@/components/article';
import { Blocks } from '@/components/blocks';
import { PageMeta } from '@/components/page-meta';
import { HELP } from '@/content/help';
import { NotFoundPage } from '@/pages/problem';

export function HelpPage() {
  return (
    <>
      <PageMeta path="/help" />
      <Article title="Help" lead="Pick the question closest to yours.">
        <LinkList
          items={HELP.map(({ slug, title, summary }) => ({
            to: `/help/${slug}`,
            title,
            text: summary,
          }))}
        />
      </Article>
    </>
  );
}

export function HelpArticlePage() {
  const { slug } = useParams();
  const article = HELP.find((candidate) => candidate.slug === slug);
  if (!article) return <NotFoundPage />;
  return (
    <>
      <PageMeta
        path={`/help/${article.slug}`}
        info={{ title: article.title, description: article.summary }}
      />
      <Article title={article.title} lead={article.summary} parent={{ to: '/help', label: 'Help' }}>
        <div className="mt-12 space-y-10">
          {article.questions.map(({ q, a }) => (
            <section key={q}>
              <h2 className="mb-3 text-2xl font-semibold">{q}</h2>
              <Blocks blocks={a} />
            </section>
          ))}
        </div>
      </Article>
    </>
  );
}
