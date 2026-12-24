import { RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import type { OpenAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { UnlockForm } from '@/features/account/unlock-form';
import { InboxLink } from '@/features/inbox/inbox-link';
import { InboxRow } from '@/features/inbox/inbox-row';
import { type InboxItem, useInbox } from '@/features/inbox/use-inbox';

export function InboxPage() {
  const { account } = useAccount();
  return (
    <>
      <PageMeta title="Inbox" />
      <h1 className="mt-10 text-4xl font-semibold">Inbox</h1>
      <p className="mt-2 max-w-prose text-muted-foreground">
        What others sent to your inbox link. Only you can open it.
      </p>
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

type View = 'all' | 'new' | 'opened';
const VIEWS: { view: View; label: string; empty: string }[] = [
  {
    view: 'all',
    label: 'All',
    empty: 'Nothing here yet. Files stay for 7 days, then they are deleted.',
  },
  { view: 'new', label: 'Unopened', empty: 'You have opened everything that is waiting.' },
  { view: 'opened', label: 'Opened', empty: 'You have not opened anything yet.' },
];

/** "Unopened" is for what can still be opened. What ran out is found under "All". */
const belongs = ({ state, openedAt }: InboxItem, view: View): boolean => {
  if (view === 'all') return true;
  return view === 'opened' ? openedAt !== null : openedAt === null && state === 'ready';
};

function Received({ account }: { account: OpenAccount }) {
  const inbox = useInbox(account);
  const { items, hasMore, error, reload } = inbox;
  const [view, setView] = useState<View>('all');
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = items?.filter((item) => belongs(item, view));
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none">
          Received
        </h2>
        <Button variant="outline" size="sm" onClick={reload}>
          <RefreshCw aria-hidden />
          Check for new files
        </Button>
      </div>
      <div role="group" aria-label="Show" className="mt-4 flex flex-wrap gap-2">
        {VIEWS.map(({ view: value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={view === value ? 'default' : 'outline'}
            aria-pressed={view === value}
            onClick={() => {
              setView(value);
            }}
          >
            {label}
            {items &&
              ` (${items.filter((item) => belongs(item, value)).length}${hasMore ? '+' : ''})`}
          </Button>
        ))}
      </div>
      <div className="mt-4 space-y-4">
        <FormError message={error} />
        {!items && !error && (
          <p role="status" className="text-muted-foreground">
            Opening your inbox
          </p>
        )}
        {shown?.length === 0 && (
          <p className="border-l-4 border-highlight py-1 pl-4 text-muted-foreground">
            {VIEWS.find((entry) => entry.view === view)?.empty}
          </p>
        )}
        {shown && shown.length > 0 && (
          <ul className="divide-y border-y">
            {shown.map((item) => (
              <InboxRow
                key={item.id}
                item={item}
                onOpened={() => {
                  inbox.markOpened(item.id);
                }}
                onRemove={() => inbox.remove(item.id)}
                onForget={async () => {
                  await inbox.forget(item.id);
                  // The button that had focus is gone with its row.
                  heading.current?.focus();
                }}
              />
            ))}
          </ul>
        )}
        {hasMore && (
          <Button variant="outline" onClick={() => void inbox.loadMore()}>
            Show older files
          </Button>
        )}
        <p className="text-sm text-muted-foreground">
          The entry of a file stays for 180 days after the file is gone, unless you remove it. It is
          locked with your key, like the file was.
        </p>
      </div>
    </section>
  );
}
