import { useState } from 'react';
import { Link } from 'react-router';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/account-context';
import { UnlockForm } from '@/features/account/unlock-form';
import { type Share, useShares } from '@/features/account/use-shares';
import type { Label } from '@/features/account/label';
import { ReceiptList } from '@/features/receipts/receipt-list';
import { ENDINGS, isEnded, openedText } from '@/features/send/ended';
import { ConfirmationWords } from '@/components/confirmation-words';
import { cn } from '@/lib/cn';
import { formatDate, formatDeadline, formatSize } from '@/lib/format';

function describe({ state, expiresAt }: Share): { label: string; live: boolean } {
  if (isEnded(state)) return { label: ENDINGS[state].short, live: false };
  if (state === 'uploading') return { label: 'Upload not finished', live: false };
  return { label: `Active for ${formatDeadline(expiresAt)}`, live: true };
}

function openings({ opens, maxOpens }: Share): string {
  const times = openedText(opens);
  return opens === 0 || maxOpens === null || maxOpens === 1 ? times : `${times} of ${maxOpens}`;
}

export function AccountPage() {
  const { account } = useAccount();
  const { shares, labels, hasMore, error, loadMore, stop, reload } = useShares();

  return (
    <>
      <PageMeta title="Sent files" />
      <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-semibold">Sent files</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/">Send a file</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/account/payment">Send payment details</Link>
          </Button>
        </div>
      </div>

      <div className="mt-8 space-y-8">
        {!account && (shares?.length ?? 0) > 0 && (
          <UnlockForm reason="File names are encrypted. Enter your password to read them." />
        )}
        {error && (
          <div className="space-y-4">
            <FormError message={error} />
            <Button variant="outline" onClick={reload}>
              Try again
            </Button>
          </div>
        )}
        {!shares && !error && (
          <p role="status" className="text-muted-foreground">
            Loading your files
          </p>
        )}
        {shares?.length === 0 && (
          <div className="border-l-4 border-highlight pl-5">
            <h2 className="text-xl font-semibold">Nothing sent yet</h2>
            <p className="mt-1 text-muted-foreground">
              Files you send while signed in appear here, so you can see when they were opened and
              stop a link early.
            </p>
          </div>
        )}
        {shares && shares.length > 0 && (
          <ul className="divide-y border-y">
            {shares.map((share) => (
              <ShareRow
                key={share.id}
                share={share}
                label={labels.get(share.id) ?? null}
                locked={!account}
                onStop={() => stop(share.id)}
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
    </>
  );
}

interface ShareRowProps {
  share: Share;
  label: Label | null;
  locked: boolean;
  onStop: () => Promise<void>;
}

function ShareRow({ share, label: note, locked, onStop }: ShareRowProps) {
  const name = locked ? 'Name locked' : (note?.name ?? 'Unnamed file');
  const [shown, setShown] = useState<'words' | 'receipts' | null>(null);
  const [step, setStep] = useState<'idle' | 'asking' | 'stopping'>('idle');
  const { label, live } = describe(share);
  const toggle = (panel: 'words' | 'receipts') => () => {
    setShown((now) => (now === panel ? null : panel));
  };
  return (
    <li className="py-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 md:grid md:grid-cols-[minmax(0,1fr)_11rem_13rem] md:justify-items-start">
        <div className="min-w-0 basis-full">
          <h2 className="break-words text-lg font-medium">{name}</h2>
          <p className="text-sm text-muted-foreground">
            {formatSize(share.size)}, sent {formatDate(share.createdAt)}
            {share.hasPassword && ', with a password'}
          </p>
        </div>
        <div className="text-sm">
          <p className={cn('font-medium', live ? 'text-success' : 'text-muted-foreground')}>
            {label}
          </p>
          <p className="text-muted-foreground">{openings(share)}</p>
        </div>
        {isEnded(share.state) && share.state !== 'removed' && (
          <Button asChild variant="outline" size="sm">
            <Link
              to={note?.words ? '/account/payment' : '/'}
              aria-label={`Send a new one instead of ${name}`}
            >
              Send a new one
            </Link>
          </Button>
        )}
        {live && step === 'idle' && (
          <Button
            variant="outline"
            size="sm"
            aria-label={`Stop the link for ${name}`}
            onClick={() => {
              setStep('asking');
            }}
          >
            Stop link
          </Button>
        )}
        {live && step !== 'idle' && (
          <div role="group" aria-label="Stop this link for good?" className="flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={step === 'stopping'}
              onClick={() => {
                setStep('stopping');
                void onStop().then(() => {
                  setStep('idle');
                });
              }}
            >
              Stop for good
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStep('idle');
              }}
            >
              Keep
            </Button>
          </div>
        )}
      </div>
      {note && (note.words ?? share.opens > 0) && (
        <div className="mt-2 flex flex-wrap gap-x-6">
          {note.words && (
            <Toggle name={name} open={shown === 'words'} onToggle={toggle('words')}>
              Six words
            </Toggle>
          )}
          {share.opens > 0 && (
            <Toggle name={name} open={shown === 'receipts'} onToggle={toggle('receipts')}>
              Receipts
            </Toggle>
          )}
        </div>
      )}
      {note?.words && shown === 'words' && (
        <div className="mt-3 rounded-lg bg-secondary p-4">
          <p className="text-sm">Read these out when they call you. Never send them in writing.</p>
          <ConfirmationWords words={note.words} />
        </div>
      )}
      {note && shown === 'receipts' && (
        <div className="mt-3">
          <ReceiptList shareId={share.id} name={name} opens={share.opens} label={note} />
        </div>
      )}
    </li>
  );
}

interface ToggleProps {
  name: string;
  open: boolean;
  onToggle: () => void;
  children: string;
}

function Toggle({ name, open, onToggle, children }: ToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${children} for ${name}`}
      onClick={onToggle}
      className="py-2 text-sm font-medium underline underline-offset-4"
    >
      {children}
    </button>
  );
}
