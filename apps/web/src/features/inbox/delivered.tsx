import { Clock, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { PageLink } from '@/components/page-link';
import { SideNotes } from '@/components/side-notes';
import { Facts } from '@/components/facts';
import { StatusChip } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { isEnded } from '@/features/send/ended';
import { useShareStatus } from '@/features/send/use-share-status';
import { useNow } from '@/hooks/use-now';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { formatDeadline, formatSize } from '@/lib/format';
import type { Delivery } from './use-inbox-send';

/** What the sender learns when an item is no longer in the inbox. */
const LEFT_INBOX = {
  expired: { title: 'Its time is over', text: 'It is no longer in their inbox.' },
  deleted: { title: 'No longer in their inbox', text: 'It was deleted there.' },
} as const;

export function Delivered({ delivery, onAgain }: { delivery: Delivery; onAgain: () => void }) {
  const [takenBack, setTakenBack] = useState(false);
  const { busy, error, run } = useTask();
  const now = useNow();
  const status = useShareStatus(delivery.id, delivery.manageToken, delivery.expiresAt);
  const opened = (status?.opens ?? 0) > 0;
  const again = <Button onClick={onAgain}>Send something else</Button>;
  if (takenBack) {
    return (
      <div className="flex min-h-64 flex-col items-start justify-center gap-4">
        <FocusHeading key="taken-back">Taken back</FocusHeading>
        <p>The file is gone from their inbox. If they already saved it, they still have it.</p>
        {again}
      </div>
    );
  }
  if (status && isEnded(status.state)) {
    const { title, text } = LEFT_INBOX[status.state === 'expired' ? 'expired' : 'deleted'];
    return (
      <div className="flex min-h-64 flex-col items-start justify-center gap-4">
        <h2 className="text-2xl font-semibold">{title}</h2>
        <p role="status">
          {opened ? 'They opened it before that. ' : 'They had not opened it. '}
          {text}
        </p>
        {again}
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div>
        <FocusHeading>Delivered</FocusHeading>
        <p className="mt-1">
          <strong className="break-words">{delivery.name}</strong> ({formatSize(delivery.size)}) is
          in their inbox. They will see it there when they sign in.
        </p>
      </div>
      <Facts
        facts={[
          {
            label: 'State',
            value: (
              <span role="status">
                {opened ? (
                  <StatusChip tone="good" icon={Eye}>
                    They have opened it
                  </StatusChip>
                ) : (
                  <StatusChip tone="attention" icon={EyeOff}>
                    Not opened yet
                  </StatusChip>
                )}
              </span>
            ),
          },
          {
            label: 'Stays there for',
            value: (
              <StatusChip tone="plain" icon={Clock}>
                {formatDeadline(delivery.expiresAt, now)}
              </StatusChip>
            ),
          },
        ]}
      />
      <SideNotes
        title="Good to know"
        notes={[
          'We do not notify them, so let them know yourself.',
          'Only the owner of the inbox can open it. Not us, and not even you.',
          'It stays until they delete it, for 7 days at most.',
          delivery.remembered ? (
            <>
              You can follow it, or take it back, from{' '}
              <PageLink to="/account/sent" className="underline underline-offset-4">
                your sent files
              </PageLink>
              .
            </>
          ) : (
            'You can only take it back from this page, so do it before you close it.'
          ),
        ]}
      />
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        {again}
        <Button
          variant="outline"
          busy={busy}
          onClick={() => {
            void run(async () => {
              await api.revokeShare(delivery.id, delivery.manageToken);
              setTakenBack(true);
            });
          }}
        >
          Take it back
        </Button>
      </div>
    </div>
  );
}
