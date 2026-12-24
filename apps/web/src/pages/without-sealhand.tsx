import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BackLink, HOME } from '@/components/back-link';
import { PageMeta } from '@/components/page-meta';

function Command({ children }: { children: string }) {
  return (
    <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-deep p-4 font-mono text-sm text-deep-foreground">
      {children}
    </pre>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t pt-8">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export function WithoutSealhandPage() {
  return (
    <>
      <PageMeta path="/without-sealhand" />
      <div className="mx-auto w-full max-w-3xl space-y-10 px-5 py-14 sm:px-8">
        <div>
          <BackLink {...HOME} />
          <h1 className="text-4xl font-semibold sm:text-5xl">Open your files without us</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Sealhand locks files in the open age format. If you keep the locked file and its key, a
            free tool opens it, even if this site is gone.
          </p>
        </div>
        <Step title="1. Save the locked file and its key">
          <p>
            After you open a file, choose <strong>Keep a locked copy that works without us</strong>.
            You get two files, one ending in <code>.age</code> and one ending in{' '}
            <code>.key.txt</code>. Anyone with both can read the file, so store them apart.
          </p>
        </Step>
        <Step title="2. Get the age tool">
          <p>
            Download it from its own project page,{' '}
            <a
              href="https://github.com/FiloSottile/age/releases"
              rel="noreferrer"
              className="underline"
            >
              github.com/FiloSottile/age
            </a>
            . You need version 1.3 or later, because our keys also resist future quantum computers
            and older versions do not know them.
          </p>
        </Step>
        <Step title="3. Run one command">
          <p>For a file called report.pdf:</p>
          <Command>{'age -d -i report.pdf.key.txt -o report.pdf report.pdf.age'}</Command>
          <p>
            If a single byte was changed, age stops with an error. Do not use a file it did not
            finish.
          </p>
        </Step>
        <Step title="Files you locked with a password">
          <p>
            Files from{' '}
            <Link to="/lock" className="underline">
              Lock without sending
            </Link>{' '}
            have no key file. age asks for the password:
          </p>
          <Command>{'age -d -o report.pdf report.pdf.age'}</Command>
        </Step>
      </div>
    </>
  );
}
