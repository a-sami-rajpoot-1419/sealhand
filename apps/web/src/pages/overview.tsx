import type { OverviewResponse } from '@sealhand/shared';
import {
  Banknote,
  Check,
  Circle,
  FileText,
  FileUp,
  HardDrive,
  Inbox,
  Link2,
  type LucideIcon,
  MailOpen,
  Send,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { StatusChip, type Tone } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/account-context';
import { ProfileForm } from '@/features/account/profile-fields';
import { UnlockForm } from '@/features/account/unlock-form';
import { useShares } from '@/features/account/use-shares';
import type { OpenAccount } from '@/features/account/account-actions';
import { InboxLinkCopy } from '@/features/inbox/inbox-link';
import { useInbox } from '@/features/inbox/use-inbox';
import { ENDINGS, isEnded, openedText } from '@/features/send/ended';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { explain } from '@/lib/explain';
import { safeFileName } from '@/lib/file-name';
import { formatDate, formatSize } from '@/lib/format';

const RECENT = 6;

export function OverviewPage() {
  const { account, profile } = useAccount();
  const { overview, error, reload } = useOverview();
  return (
    <>
      <PageMeta title="Overview" />
      <div className="mt-10">
        <h1 className="break-words text-4xl font-semibold">
          {profile ? `Hello, ${profile.first}.` : 'Hello.'}
        </h1>
        <p className="mt-2 text-muted-foreground">Here is what is happening with your files.</p>
      </div>
      <div className="mt-8 space-y-10">
        {!account && (
          <UnlockForm reason="Your account is locked because the page was reloaded. Enter your password to read names and send with receipts." />
        )}
        {account && profile === null && <AskName account={account} />}
        <Actions />
        {error && (
          <div className="space-y-4">
            <FormError message={error} />
            <Button variant="outline" onClick={reload}>
              Try again
            </Button>
          </div>
        )}
        {overview && <Numbers overview={overview} />}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          {account ? <Recent account={account} /> : <RecentlySent />}
          <div className="space-y-8">
            {account && overview?.hasInbox && <InboxLinkCopy account={account} />}
            {overview && <Checklist hasInbox={overview.hasInbox} />}
          </div>
        </div>
      </div>
    </>
  );
}

function useOverview() {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.getOverview(controller.signal).then(
      (reply) => {
        setOverview(reply);
        setError(null);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setError(explain(failure));
      },
    );
    return () => {
      controller.abort();
    };
  }, [attempt]);
  return {
    overview,
    error,
    reload: () => {
      setAttempt((count) => count + 1);
    },
  };
}

/** For accounts from before we asked for a name. */
function AskName({ account }: { account: OpenAccount }) {
  return (
    <section className="max-w-xl rounded-xl border-l-4 border-highlight bg-muted p-5">
      <h2 className="text-xl font-semibold">What should we call you?</h2>
      <p className="mb-5 mt-1 text-muted-foreground">
        Only you see this. It is locked with your key, so we cannot read it.
      </p>
      <ProfileForm account={account} />
    </section>
  );
}

const ACTIONS: { to: string; label: string; icon: LucideIcon; state?: { mode: 'text' } }[] = [
  { to: '/account/send', label: 'Send a file', icon: FileUp },
  { to: '/account/send', label: 'Send a text', icon: FileText, state: { mode: 'text' } },
  { to: '/account/payment', label: 'Send payment details', icon: Banknote },
  { to: '/account/inbox', label: 'Receive files', icon: Inbox },
];

function Actions() {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {ACTIONS.map(({ to, label, icon: Icon, state }, index) => (
        <li key={label}>
          <Link
            to={to}
            state={state}
            className={cn(
              'flex h-full min-h-24 flex-col justify-between gap-3 rounded-xl p-4 font-medium',
              index === 0
                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                : 'bg-secondary hover:bg-secondary/70',
            )}
          >
            <Icon aria-hidden className="size-6" />
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Numbers({ overview }: { overview: OverviewResponse }) {
  const { activeLinks, openedThisWeek, inboxWaiting, usedBytes, maxBytes } = overview;
  const share = maxBytes > 0 ? Math.round((usedBytes / maxBytes) * 100) : 0;
  const cards: { label: string; value: ReactNode; icon: LucideIcon; to: string; tone: Tone }[] = [
    {
      label: 'Active links',
      value: activeLinks,
      icon: Link2,
      to: '/account/sent',
      tone: activeLinks > 0 ? 'good' : 'plain',
    },
    {
      label: 'Opened in 7 days',
      value: openedThisWeek,
      icon: MailOpen,
      to: '/account/sent',
      tone: openedThisWeek > 0 ? 'good' : 'plain',
    },
    {
      label: 'Waiting in your inbox',
      value: inboxWaiting,
      icon: Inbox,
      to: '/account/inbox',
      tone: inboxWaiting > 0 ? 'attention' : 'plain',
    },
    {
      label: `Space used, of ${formatSize(maxBytes)}`,
      value: formatSize(usedBytes),
      icon: HardDrive,
      to: '/account/sent',
      tone: share >= 90 ? 'bad' : share >= 70 ? 'attention' : 'plain',
    },
  ];
  return (
    <section aria-label="Your account in numbers">
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ label, value, icon: Icon, to, tone }) => (
          <li key={label}>
            <Link
              to={to}
              className={cn('block h-full rounded-xl border border-l-4 p-4 hover:bg-secondary/50', {
                'border-l-success': tone === 'good',
                'border-l-attention': tone === 'attention',
                'border-l-destructive': tone === 'bad',
              })}
            >
              <span className="flex items-center justify-between gap-2">
                <span
                  className={cn('text-3xl font-semibold', {
                    'text-success': tone === 'good',
                    'text-attention': tone === 'attention',
                    'text-destructive': tone === 'bad',
                  })}
                >
                  {value}
                </span>
                <Icon aria-hidden className="size-5 text-muted-foreground" />
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Entry {
  id: string;
  received: boolean;
  name: string;
  date: string;
  tone: Tone;
  text: string;
}

function useSentEntries(): { entries: Entry[] | null; error: string | null } {
  const { shares, labels, error } = useShares();
  const { account } = useAccount();
  const entries =
    shares?.map((share): Entry => {
      const opened = share.opens > 0;
      const ended = isEnded(share.state) ? ENDINGS[share.state].short : null;
      return {
        id: share.id,
        received: false,
        name: account ? (labels.get(share.id)?.name ?? 'Unnamed file') : 'Name locked',
        date: share.createdAt,
        tone: opened ? 'good' : ended ? 'plain' : 'attention',
        text: ended ?? openedText(share.opens),
      };
    }) ?? null;
  return { entries, error };
}

function RecentlySent() {
  const { entries, error } = useSentEntries();
  return <Latest entries={entries} error={error} />;
}

function Recent({ account }: { account: OpenAccount }) {
  const sent = useSentEntries();
  const inbox = useInbox(account);
  const received =
    inbox.items?.map(({ id, opened, openedAt, state, createdAt }): Entry => ({
      id,
      received: true,
      name: opened ? safeFileName(opened.metadata.name) : 'Unreadable item',
      date: createdAt,
      tone: openedAt ? 'good' : state === 'ready' ? 'attention' : 'plain',
      text: openedAt ? 'You opened it' : state === 'ready' ? 'Waiting for you' : 'Never opened',
    })) ?? null;
  const entries = sent.entries && received && [...sent.entries, ...received];
  return <Latest entries={entries} error={sent.error ?? inbox.error} />;
}

function Latest({ entries, error }: { entries: Entry[] | null; error: string | null }) {
  const latest = entries?.toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, RECENT);
  return (
    <section aria-labelledby="latest">
      <h2 id="latest" className="text-2xl font-semibold">
        Latest activity
      </h2>
      <div className="mt-4">
        <FormError message={error} />
        {!latest && !error && (
          <p role="status" className="text-muted-foreground">
            Loading your activity
          </p>
        )}
        {latest?.length === 0 && (
          <div className="border-l-4 border-highlight pl-5">
            <h3 className="text-lg font-semibold">Nothing yet</h3>
            <p className="mt-1 text-muted-foreground">
              What you send and receive appears here, so you can see at once when it was opened.
            </p>
          </div>
        )}
        {latest && latest.length > 0 && (
          <ul className="divide-y border-y">
            {latest.map(({ id, received, name, date, tone, text }) => {
              const Icon = received ? Inbox : Send;
              return (
                <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate font-medium">{name}</p>
                    <p className="text-sm text-muted-foreground">
                      {received ? 'Received' : 'Sent'} {formatDate(date)}
                    </p>
                  </div>
                  <StatusChip tone={tone}>{text}</StatusChip>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Shown until everything is done. */
function Checklist({ hasInbox }: { hasInbox: boolean }) {
  const { details, profile } = useAccount();
  if (!details) return null;
  const items = [
    // Signing up is not possible without saving it.
    { done: true, text: 'Recovery key saved', to: '/account/settings' },
    {
      done: profile !== null,
      text: profile === null ? 'Add your name' : 'Name added',
      to: '/account/settings',
    },
    {
      done: details.authenticator,
      text: details.authenticator
        ? 'Authenticator app on'
        : 'Protect your sign-in with an authenticator app',
      to: '/account/settings#authenticator',
    },
    {
      done: hasInbox,
      text: hasInbox ? 'Inbox link made' : 'Make your inbox link',
      to: '/account/inbox',
    },
  ];
  if (items.every(({ done }) => done)) return null;
  return (
    <section aria-labelledby="set-up" className="rounded-xl border p-5">
      <h2 id="set-up" className="text-lg font-semibold">
        Finish setting up
      </h2>
      <ul className="mt-3 space-y-3">
        {items.map(({ done, text, to }) => (
          <li key={text} className="flex gap-3">
            {done ? (
              <Check aria-hidden className="mt-1 size-5 shrink-0 text-success" strokeWidth={3} />
            ) : (
              <Circle aria-hidden className="mt-1 size-5 shrink-0 text-attention" />
            )}
            {done ? (
              <span className="text-muted-foreground">
                {text}
                <span className="sr-only">, done</span>
              </span>
            ) : (
              <Link to={to} className="font-medium underline underline-offset-4">
                {text}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
