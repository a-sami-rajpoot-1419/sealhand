import { useState } from 'react';
import { ConfirmationWords } from '@/components/confirmation-words';
import { CopyField } from '@/components/copy-field';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Seal } from '@/components/seal';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatDeadline, formatSize } from '@/lib/format';
import type { SentItem } from './use-send';

interface SentPanelProps {
  sent: SentItem;
  /** The label of the button that starts over. */
  again: string;
  onAgain: () => void;
}

export function SentPanel({ sent, again, onAgain }: SentPanelProps) {
  const [removal, setRemoval] = useState<'none' | 'working' | 'done' | 'failed'>('none');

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

  if (removal === 'done') {
    return (
      <div className="flex min-h-64 flex-col items-start justify-center">
        <FocusHeading>Link stopped</FocusHeading>
        <p className="mt-1 text-muted-foreground">
          Nobody can open it any more, and the stored copy will be deleted.
        </p>
        <Button className="mt-6" onClick={onAgain}>
          {again}
        </Button>
      </div>
    );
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

      {sent.words && (
        <div className="rounded-lg bg-secondary p-4">
          <h3 className="font-semibold">Read these six words when they call you</h3>
          <ConfirmationWords words={sent.words} />
          <p className="mt-3 text-sm text-muted-foreground">
            Say them on the phone only. Do not send them with the link. They stay with this entry in
            your sent files.
          </p>
        </div>
      )}

      <ul className="space-y-2 text-base text-muted-foreground">
        <li>
          {sent.options.once ? 'Works for one opening, ' : 'Works '}
          for the next {formatDeadline(sent.expiresAt)}.
        </li>
        {sent.options.password !== null ? (
          <li>Give them the password separately. Without it, the link opens nothing.</li>
        ) : (
          <li>Anyone with the whole link can open it, so send it privately.</li>
        )}
        {sent.receipts && (
          <li>You will find a signed receipt in your sent files once it is opened.</li>
        )}
        <li>They will see this same seal. If theirs looks different, it is not yours.</li>
      </ul>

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
        <Button variant="ghost" onClick={remove} disabled={removal === 'working'}>
          Stop this link
        </Button>
      </div>
    </div>
  );
}
