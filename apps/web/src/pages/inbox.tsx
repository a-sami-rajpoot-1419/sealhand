import { useRef } from 'react';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import type { OpenAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { UnlockForm } from '@/features/account/unlock-form';
import { InboxLink } from '@/features/inbox/inbox-link';
import { InboxRow } from '@/features/inbox/inbox-row';
import { useInbox } from '@/features/inbox/use-inbox';

export function InboxPage() {
  const { account } = useAccount();
  return (
    <>
      <PageMeta title="Inbox" indexed={false} />
      <h1 className="mt-10 text-4xl font-semibold">Inbox</h1>
      <div className="mt-8 space-y-10">
        {account ? (
          <>
            <InboxLink account={account} />
            <Received account={account} />
          </>
        ) : (
          <UnlockForm reason="Everything here is locked with your key. Enter your password to open it." />
        )}
      </div>
    </>
  );
}

function Received({ account }: { account: OpenAccount }) {
  const { items, hasMore, error, loadMore, remove, reload } = useInbox(account);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none">
          Received
        </h2>
        <Button variant="outline" size="sm" onClick={reload}>
          Check for new files
        </Button>
      </div>
      <div className="mt-4 space-y-4">
        <FormError message={error} />
        {!items && !error && (
          <p role="status" className="text-muted-foreground">
            Opening your inbox
          </p>
        )}
        {items?.length === 0 && (
          <p className="text-muted-foreground">
            Nothing here yet. Files stay for 7 days, then they are deleted.
          </p>
        )}
        {items && items.length > 0 && (
          <ul className="divide-y border-y">
            {items.map((item) => (
              <InboxRow
                key={item.id}
                item={item}
                onRemove={async () => {
                  await remove(item.id);
                  // The button that had focus is gone with its row.
                  heading.current?.focus();
                }}
              />
            ))}
          </ul>
        )}
        {hasMore && (
          <Button variant="outline" onClick={() => void loadMore()}>
            Show older files
          </Button>
        )}
      </div>
    </section>
  );
}
