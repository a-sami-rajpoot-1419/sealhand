import { useEffect } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { ReceivePanel } from '@/features/receive/receive-panel';

function SealYourOwn() {
  return (
    <section className="max-w-md border-t-4 border-field-foreground/25 pt-5">
      <h2 className="text-lg font-semibold">Want to send something back?</h2>
      <p className="mt-1 text-field-muted">
        Seal a file or a text of your own the same way. It is free and needs no account.
      </p>
      <Button asChild className="mt-4">
        <Link to="/">Seal something of your own</Link>
      </Button>
    </section>
  );
}

export function ReceivePage() {
  const { shareId = '' } = useParams();
  const location = useLocation();
  const { hash, pathname } = location;
  const navigate = useNavigate();
  const kept = (location.state as { secret?: string } | null)?.secret ?? '';
  const secret = hash.slice(1) || kept;

  // Takes the key out of the address bar, where it could end up in a screenshot or a synced
  // history. It stays with this tab, so reloading the page still works.
  useEffect(() => {
    if (hash) void navigate(pathname, { replace: true, state: { secret: hash.slice(1) } });
  }, [hash, pathname, navigate]);

  return (
    <>
      <PageMeta title="Open something sealed" />
      <Hero
        title="Someone sealed something for you."
        lead="It was locked before it left their device. Your browser unlocks it here, and we never see what is inside."
        aside={<SealYourOwn />}
      >
        <ReceivePanel key={`${shareId}#${secret}`} shareId={shareId} secretText={secret} />
      </Hero>
    </>
  );
}
