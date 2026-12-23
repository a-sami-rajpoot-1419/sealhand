import { useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { ReceivePanel } from '@/features/receive/receive-panel';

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
      <PageMeta title="Open a sealed file" indexed={false} />
      <Hero
        title="Someone sealed a file for you."
        lead="It was locked before it left their device. Your browser unlocks it here, and we never see what is inside."
      >
        <ReceivePanel key={`${shareId}#${secret}`} shareId={shareId} secretText={secret} />
      </Hero>
    </>
  );
}
