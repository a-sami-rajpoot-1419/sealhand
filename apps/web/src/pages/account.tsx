import { useState } from 'react';
import { Link } from 'react-router';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/account-context';
import { UnlockForm } from '@/features/account/unlock-form';
import { type Share, useShares } from '@/features/account/use-shares';
import { cn } from '@/lib/cn';
import { formatDate, formatDeadline, formatSize } from '@/lib/format';

function describe(share: Share): { label: string; live: boolean } {
  switch (share.state) {
    case 'ready':
      return { label: `Active for ${formatDeadline(share.expiresAt)}`, live: true };
    case 'uploading':
      return { label: 'Upload not finished', live: false };
    case 'consumed':
      return { label: 'Opened, link used up', live: false };
    case 'revoked':
      return { label: 'Stopped', live: false };
    case 'expired':
      return { label: 'Expired', live: false };
  }
}

function openings({ opens, maxOpens }: Share): string {
  if (opens === 0) return 'Not opened yet';
  const times = opens === 1 ? 'Opened once' : `Opened ${opens} times`;
  return maxOpens === null || maxOpens === 1 ? times : `${times} of ${maxOpens}`;
}

export function AccountPage() {
  const { account } = useAccount();
  const { shares, names, hasMore, error, loadMore, stop, reload } = useShares();

  return (
    <>
      <PageMeta title="Sent files" indexed={false} />
      <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-semibold">Sent files</h1>
        <Button asChild>
          <Link to="/">Send a file</Link>
        </Button>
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
                name={account ? (names.get(share.id) ?? 'Unnamed file') : 'Name locked'}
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
  name: string;
  onStop: () => Promise<void>;
}

function ShareRow({ share, name, onStop }: ShareRowProps) {
  const [step, setStep] = useState<'idle' | 'asking' | 'stopping'>('idle');
  const { label, live } = describe(share);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5 md:grid md:grid-cols-[minmax(0,1fr)_11rem_13rem] md:justify-items-start">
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
    </li>
  );
}
