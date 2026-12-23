import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/account-context';

export function AccountDeletedPage() {
  const { expire } = useAccount();
  const location = useLocation();
  const deleted = (location.state as { deleted?: boolean } | null)?.deleted === true;

  // Only after a real deletion, so opening this address by hand signs nobody out.
  useEffect(() => {
    if (deleted) expire();
  }, [deleted, expire]);

  return (
    <>
      <PageMeta title="Account deleted" indexed={false} />
      <Hero
        title="Your account is deleted."
        lead="Your links no longer work, and the stored files are being removed."
      >
        <h2 className="text-2xl font-semibold">Thank you for using Sealhand</h2>
        <p className="mt-2 text-muted-foreground">
          You can still send files up to 25 MB without an account.
        </p>
        <Button asChild className="mt-6">
          <Link to="/">Go to the home page</Link>
        </Button>
      </Hero>
    </>
  );
}
