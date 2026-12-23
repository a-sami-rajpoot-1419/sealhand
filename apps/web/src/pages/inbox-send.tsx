import { useLocation, useParams } from 'react-router';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { InboxSendPanel } from '@/features/inbox/inbox-send-panel';

export function InboxSendPage() {
  const { inboxId = '' } = useParams();
  // Not a secret: it only proves which key belongs to this inbox, so it can stay in the address.
  const { hash } = useLocation();
  return (
    <>
      <PageMeta title="Send to a private inbox" indexed={false} />
      <Hero
        title="Send a file to a private inbox."
        lead="It is locked on your device with the owner's key. After that only they can open it. Not us, and not even you."
      >
        <InboxSendPanel key={`${inboxId}${hash}`} inbox={inboxId} fragment={hash} />
      </Hero>
    </>
  );
}
