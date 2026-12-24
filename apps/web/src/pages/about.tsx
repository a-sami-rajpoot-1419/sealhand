import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BackLink, HOME } from '@/components/back-link';
import { PageMeta } from '@/components/page-meta';
import { OPERATOR, PROFILES, SITE } from '@/content/site';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t pt-8">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function AboutPage() {
  return (
    <>
      <PageMeta path="/about" />
      <div className="mx-auto w-full max-w-3xl space-y-10 px-5 py-14 sm:px-8">
        <div>
          <BackLink {...HOME} />
          <h1 className="text-4xl font-semibold sm:text-5xl">Who makes Sealhand</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            I am {OPERATOR.name}, an independent developer in {OPERATOR.country}. I designed and
            built Sealhand, and I run it.
          </p>
        </div>
        <Section title="What it is">
          <p>
            A free service for sending files and payment details that only the right person can
            open. It is also part of my portfolio, so all of the{' '}
            <a href={SITE.source} rel="noreferrer" className="underline underline-offset-4">
              source code
            </a>{' '}
            is public, including its tests and{' '}
            <Link to="/benchmarks" className="underline underline-offset-4">
              how fast it is
            </Link>
            .
          </p>
        </Section>
        <Section title="What it is not">
          <p>
            There is no company behind it, and no outside party has audited it. It runs on free
            hosting, so it can be full or offline. For files that would cause real harm in the wrong
            hands, use something that has been audited.
          </p>
        </Section>
        <Section title="Get in touch">
          <p>
            Write to{' '}
            <a
              href={`mailto:${OPERATOR.email}`}
              className="break-words underline underline-offset-4"
            >
              {OPERATOR.email}
            </a>
            . For a security problem, please read the{' '}
            <Link to="/legal/security" className="underline underline-offset-4">
              security policy
            </Link>{' '}
            first.
          </p>
          <ul className="flex flex-wrap gap-x-6">
            {PROFILES.map(({ name, url }) => (
              <li key={name}>
                <a
                  href={url}
                  rel="noreferrer me"
                  className="inline-block py-1.5 underline underline-offset-4"
                >
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
