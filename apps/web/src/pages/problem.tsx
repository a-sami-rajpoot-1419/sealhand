import { useEffect, useState } from 'react';
import { Link, useRouteError } from 'react-router';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { mayReload } from '@/lib/load-page';

export function NotFoundPage() {
  return (
    <>
      <PageMeta title="Page not found" />
      <Hero
        title="There is nothing here."
        lead="The address may be mistyped, or the page has moved."
      >
        <h2 className="text-2xl font-semibold">Where to next?</h2>
        <p className="mt-2 text-muted-foreground">
          If someone sent you a link, copy all of it again, including the part after the # sign.
        </p>
        <Button asChild className="mt-6">
          <Link to="/">Go to the home page</Link>
        </Button>
      </Hero>
    </>
  );
}

/** Shown when a page crashes or fails to load, for example right after an update. */
export function CrashPage() {
  const error = useRouteError();
  // Decided once, because asking counts as a reload.
  const [reloading] = useState(() => mayReload(error));
  useEffect(() => {
    // eslint-disable-next-line no-console -- the only record of a crash in someone's browser
    console.error(error);
    if (reloading) window.location.reload();
  }, [error, reloading]);
  if (reloading) {
    return (
      <Hero title="One moment." lead="Your connection dropped while this page was loading.">
        <p role="status">Trying again.</p>
      </Hero>
    );
  }
  return (
    <>
      <PageMeta title="Something went wrong" />
      <Hero title="This page stopped working." lead="Reloading usually fixes it.">
        <p>Your files are not affected.</p>
        <Button
          className="mt-6"
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload the page
        </Button>
      </Hero>
    </>
  );
}
