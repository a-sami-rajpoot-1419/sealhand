import { LEGAL_VERSIONS } from '@sealhand/shared';
import { useParams } from 'react-router';
import { Article, LinkList } from '@/components/article';
import { Blocks } from '@/components/blocks';
import { PageMeta } from '@/components/page-meta';
import { LEGAL } from '@/content/legal';
import { hasPlaceholders } from '@/content/site';
import { NotFoundPage } from '@/pages/problem';

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const versionOf = (id: keyof typeof LEGAL_VERSIONS): string =>
  `Version of ${DATE.format(new Date(LEGAL_VERSIONS[id]))}`;

export function LegalPage() {
  return (
    <>
      <PageMeta path="/legal" />
      <Article title="Legal" lead="The rules for using Sealhand, and what we do with your data.">
        <LinkList
          items={LEGAL.map(({ id, title, summary }) => ({
            to: `/legal/${id}`,
            title,
            text: summary,
            note: versionOf(id),
          }))}
        />
      </Article>
    </>
  );
}

export function LegalDocumentPage() {
  const { id } = useParams();
  const document = LEGAL.find((candidate) => candidate.id === id);
  if (!document) return <NotFoundPage />;
  return (
    <>
      <PageMeta
        path={`/legal/${document.id}`}
        info={{ title: document.title, description: document.summary }}
      />
      <Article
        title={document.title}
        lead={document.summary}
        parent={{ to: '/legal', label: 'Legal' }}
      >
        <p className="mt-5 text-sm text-muted-foreground">{versionOf(document.id)}</p>
        {hasPlaceholders && (
          <p role="note" className="mt-6 rounded-lg border-l-4 border-highlight bg-muted p-4">
            This is a draft. No lawyer has checked it yet, and the marked details are filled in
            before Sealhand opens.
          </p>
        )}
        <div className="mt-12 space-y-10">
          {document.sections.map(({ title, body }) => (
            <section key={title}>
              <h2 className="mb-3 text-2xl font-semibold">{title}</h2>
              <Blocks blocks={body} />
            </section>
          ))}
        </div>
      </Article>
    </>
  );
}
