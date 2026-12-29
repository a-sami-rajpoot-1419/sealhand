import type { ShareState } from '@sealhand/shared';
import { Clock, Eye, EyeOff, Hash, Lock, LockOpen } from 'lucide-react';
import { useState } from 'react';
import { ConfirmationWords } from '@/components/confirmation-words';
import { CopyField } from '@/components/copy-field';
import { Facts } from '@/components/facts';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { PageLink } from '@/components/page-link';
import { Seal } from '@/components/seal';
import { SideNotes } from '@/components/side-notes';
import { StatusChip } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { useNow } from '@/hooks/use-now';
import { api } from '@/lib/api';
import { formatDeadline, formatSize } from '@/lib/format';
import { ENDINGS, type EndedState, isEnded, openedText } from './ended';
import type { SentItem } from './use-send';
import { useShareStatus } from './use-share-status';

interface SentPanelProps {
  sent: SentItem;
  /** The label of the button that starts over. */
  again: string;
  onAgain: () => void;
}

/** Keeps one announcement in place, because a screen reader only reads changes inside it. */
export function SentPanel(props: SentPanelProps) {
  const { sent } = props;
  const status = useShareStatus(sent.id, sent.manageToken, sent.expiresAt);
  const state = status?.state ?? 'ready';
  return (
    <>
      <p role="status" className="sr-only">
        {isEnded(state) ? ENDINGS[state].title : status && openedText(status.opens)}
      </p>
      <Panel {...props} state={state} opens={status?.opens ?? 0} />
    </>
  );
}

const isSoon = (iso: string, now: number): boolean => new Date(iso).getTime() - now < 3_600_000;

interface PanelProps extends SentPanelProps {
  state: ShareState;
  opens: number;
}

function Panel({ sent, again, onAgain, state, opens }: PanelProps) {
  const now = useNow();
  const [removal, setRemoval] = useState<'none' | 'working' | 'done' | 'failed'>('none');

  const current = removal === 'done' ? 'revoked' : state;

  const remove = (): void => {
    setRemoval('working');
    api.revokeShare(sent.id, sent.manageToken).then(
      () => {
        setRemoval('done');
      },
      () => {
        setRemoval('failed');
      },
    );
  };

  if (isEnded(current)) {
    return <Ended sent={sent} state={current} byHand={removal === 'done'} onAgain={onAgain} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-5">
        <Seal
          seed={sent.digest}
          label="The seal for this file"
          className="seal-pressed size-24 shrink-0 drop-shadow-md sm:size-28"
        />
        <div className="min-w-0">
          <FocusHeading>Sealed and ready</FocusHeading>
          <p className="mt-1 text-muted-foreground">
            <span className="block truncate">{sent.name}</span>
            {sent.size !== null && <span className="block text-sm">{formatSize(sent.size)}</span>}
          </p>
        </div>
      </div>

      <CopyField label="Send this link" value={sent.link} />

      {sent.words && <Words words={sent.words} />}

      <Facts
        facts={[
          {
            label: 'State',
            value: (
              <StatusChip tone={opens > 0 ? 'good' : 'attention'} icon={opens > 0 ? Eye : EyeOff}>
                {openedText(opens)}
              </StatusChip>
            ),
          },
          {
            label: 'Can be opened',
            value: (
              <StatusChip tone="plain" icon={Hash}>
                {sent.options.once ? 'Once' : 'Any number of times'}
              </StatusChip>
            ),
          },
          {
            label: 'Works for',
            value: (
              <StatusChip tone={isSoon(sent.expiresAt, now) ? 'attention' : 'plain'} icon={Clock}>
                {formatDeadline(sent.expiresAt, now)}
              </StatusChip>
            ),
          },
          {
            label: 'Password',
            value:
              sent.options.password === null ? (
                <StatusChip tone="plain" icon={LockOpen}>
                  None
                </StatusChip>
              ) : (
                <StatusChip tone="good" icon={Lock}>
                  Needed
                </StatusChip>
              ),
          },
        ]}
      />

      <SideNotes
        title="Before you send the link"
        notes={[
          sent.options.password === null
            ? 'Anyone with the whole link can open it, so send it privately.'
            : 'Give them the password separately. Without it, the link opens nothing.',
          'They will see this same seal. If theirs looks different, it is not yours.',
          ...(sent.receipts
            ? ['You will find a signed receipt in your sent files once it is opened.']
            : []),
          'This page tells you when it is opened. The key is only in the link, so copy it before you close the page.',
        ]}
      />

      <FormError
        message={
          removal === 'failed'
            ? 'The link is still active. Check your connection and try again.'
            : null
        }
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onAgain}>
          {again}
        </Button>
        <Button variant="ghost" onClick={remove} busy={removal === 'working'}>
          Stop this link
        </Button>
      </div>
    </div>
  );
}

function Words({ words }: { words: string[] }) {
  return (
    <div className="rounded-lg bg-secondary p-4">
      <h3 className="font-semibold">Read these six words when they call you</h3>
      <ConfirmationWords words={words} />
      <p className="mt-3 text-sm text-muted-foreground">
        Say them on the phone only. Do not send them with the link. They stay with this entry in
        your sent files.
      </p>
    </div>
  );
}

interface EndedProps {
  sent: SentItem;
  state: EndedState;
  /** The sender just pressed the button, so focus follows to the result. */
  byHand: boolean;
  onAgain: () => void;
}

/** Replaces the link, its timer and the stop button, which mean nothing any more. */
function Ended({ sent, state, byHand, onAgain }: EndedProps) {
  const { title, text } = ENDINGS[state];
  return (
    <div className="flex min-h-64 flex-col items-start justify-center">
      {byHand ? (
        <FocusHeading>{title}</FocusHeading>
      ) : (
        // Focus stays where it is, because nobody pressed anything.
        <h2 className="text-2xl font-semibold">{title}</h2>
      )}
      <p className="mt-1 max-w-full truncate font-medium">{sent.name}</p>
      <p className="mt-2 text-muted-foreground">{text}</p>
      {state === 'consumed' && sent.receipts && (
        <p className="mt-2 text-muted-foreground">
          The signed receipt is in{' '}
          <PageLink to="/account/sent" className="text-foreground underline underline-offset-4">
            your sent files
          </PageLink>
          .
        </p>
      )}
      {state === 'removed' && (
        <PageLink to="/legal/takedown" className="mt-2 underline underline-offset-4">
          Reports and takedowns
        </PageLink>
      )}
      {/* The call usually comes after the details were opened. */}
      {state === 'consumed' && sent.words && (
        <div className="mt-6 w-full">
          <Words words={sent.words} />
        </div>
      )}
      <Button className="mt-6" onClick={onAgain}>
        Send a new one
      </Button>
    </div>
  );
}
