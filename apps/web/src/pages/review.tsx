import {
  AppError,
  type ReportReason,
  type ReviewAction,
  type ReviewResponse,
} from '@sealhand/shared';
import { type SubmitEvent, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Facts } from '@/components/facts';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { StatusChip } from '@/components/status-chip';
import { PasswordField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { WhenReady } from '@/components/when-ready';
import { NothingOpens, openSuspect, type Suspect } from '@/features/review/open-suspect';
import { useField } from '@/hooks/use-field';
import { useNow } from '@/hooks/use-now';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { needed } from '@/lib/checks';
import { saveBlob } from '@/lib/download';
import { explain } from '@/lib/explain';
import { formatDate, formatDeadline, formatSize } from '@/lib/format';

const REASONS: Record<ReportReason, string> = {
  malware: 'Harmful program',
  fraud: 'Scam or pretending to be someone',
  illegal: 'Illegal content',
  copyright: 'Shared without permission',
  other: 'Something else',
};

const DECIDED: Record<ReviewAction, string> = {
  dismiss: 'The reports are closed, and the file was left alone.',
  remove: 'The file is stopped and its reports are closed. Its sender can still send.',
  remove_and_block: 'The file is stopped, its reports are closed, and its sender is blocked.',
};

type Step =
  | { name: 'loading' }
  | { name: 'link' }
  | { name: 'none' }
  | { name: 'failed'; message: string }
  | { name: 'review'; review: ReviewResponse }
  | { name: 'decided'; action: ReviewAction };

/** Where the operator checks one reported file. The link from the email works once. */
export function ReviewPage() {
  const location = useLocation();
  const { hash } = location;
  const navigate = useNavigate();
  const token = hash.slice(1) || ((location.state as { token?: string } | null)?.token ?? '');
  const [step, setStep] = useState<Step>(hash ? { name: 'link' } : { name: 'loading' });

  // Without a new link there may be a review that was started here before the page was reloaded.
  const unknown = step.name === 'loading';
  useEffect(() => {
    if (!unknown) return;
    const controller = new AbortController();
    api.getReview(controller.signal).then(
      (review) => {
        setStep({ name: 'review', review });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const none = error instanceof AppError && error.code === 'unauthenticated';
        setStep(none ? { name: 'none' } : { name: 'failed', message: explain(error) });
      },
    );
    return () => {
      controller.abort();
    };
  }, [unknown]);

  return (
    <div className="mx-auto w-full max-w-3xl px-5 pb-24 pt-12 sm:px-8">
      <PageMeta title="Review a report" />
      <h1 className="text-4xl font-semibold">Review a report</h1>
      <div className="mt-8">
        <WhenReady>
          {step.name === 'loading' && <p role="status">Loading the report</p>}
          {step.name === 'link' && (
            <Start
              token={token}
              onStarted={async () => {
                // The link is used, so it need not stay in the address or the history.
                await navigate('/review', { replace: true, state: { token } });
                setStep({ name: 'loading' });
              }}
            />
          )}
          {step.name === 'none' && (
            <div className="space-y-4">
              <FocusHeading>No review is open here</FocusHeading>
              <p className="text-muted-foreground">
                Open the link from the report email. A review ends one hour after it started.
              </p>
              {token && <Renew token={token} />}
            </div>
          )}
          {step.name === 'failed' && (
            <div className="space-y-4">
              <FormError message={step.message} />
              <Button
                variant="outline"
                onClick={() => {
                  setStep({ name: 'loading' });
                }}
              >
                Try again
              </Button>
            </div>
          )}
          {step.name === 'review' && (
            <Review
              review={step.review}
              onOpened={() => {
                setStep({ name: 'review', review: { ...step.review, checked: true } });
              }}
              onDecided={(action) => {
                setStep({ name: 'decided', action });
              }}
            />
          )}
          {step.name === 'decided' && (
            <div className="space-y-3">
              <FocusHeading>Decided</FocusHeading>
              <p>{DECIDED[step.action]}</p>
              <p className="text-muted-foreground">
                If you saved the file, delete it now. The link from the email no longer works.
              </p>
            </div>
          )}
        </WhenReady>
      </div>
    </div>
  );
}

function Start({ token, onStarted }: { token: string; onStarted: () => Promise<void> }) {
  const { busy, error, run } = useTask();
  const [refused, setRefused] = useState(false);
  return (
    <div className="space-y-5">
      <p>
        This link works once. Start when you have time for it: you then have one hour, in this
        browser only.
      </p>
      <FormError message={error} />
      {refused ? (
        <Renew token={token} />
      ) : (
        <Button
          size="lg"
          busy={busy}
          onClick={() => {
            void run(
              async () => {
                await api.startReview(token);
                await onStarted();
              },
              (failure) => {
                const unavailable =
                  failure instanceof AppError &&
                  ['unavailable', 'rate_limited', 'internal'].includes(failure.code);
                if (unavailable) return explain(failure);
                setRefused(true);
                return 'This link was already used, is too old, or is not complete.';
              },
            );
          }}
        >
          {busy ? 'Starting' : 'Start review'}
        </Button>
      )}
    </div>
  );
}

function Renew({ token }: { token: string }) {
  const { busy, error, run } = useTask();
  const [asked, setAsked] = useState(false);
  return (
    <div className="space-y-3">
      <FormError message={error} />
      <Button
        variant="outline"
        busy={busy}
        disabled={asked}
        onClick={() => {
          void run(async () => {
            await api.renewReview(token);
            setAsked(true);
          });
        }}
      >
        Email me a new link
      </Button>
      <p role="status" className="text-muted-foreground empty:hidden">
        {asked && 'If a report about this file is still open, a new link is on its way.'}
      </p>
    </div>
  );
}

interface ReviewProps {
  review: ReviewResponse;
  onOpened: () => void;
  onDecided: (action: ReviewAction) => void;
}

function Review({ review, onOpened, onDecided }: ReviewProps) {
  const now = useNow();
  return (
    <div className="space-y-10">
      <Facts
        facts={[
          { label: 'File', value: <span className="font-mono text-sm">{review.shareId}</span> },
          {
            label: 'State',
            value: (
              <StatusChip tone={review.state === 'ready' ? 'attention' : 'plain'}>
                {review.state === 'ready' ? 'Can still be opened' : `Ended (${review.state})`}
              </StatusChip>
            ),
          },
          ...(review.size === null
            ? []
            : [{ label: 'Size, sealed', value: formatSize(review.size) }]),
          ...(review.sentAt === null ? [] : [{ label: 'Sent', value: formatDate(review.sentAt) }]),
          ...(review.opens === null ? [] : [{ label: 'Times opened', value: review.opens }]),
          {
            label: 'Earlier blocks of this sender',
            value: (
              <StatusChip tone={review.earlierBlocks > 0 ? 'bad' : 'plain'}>
                {review.earlierBlocks}
              </StatusChip>
            ),
          },
          { label: 'Time left for this review', value: formatDeadline(review.endsAt, now) },
        ]}
      />
      <section>
        <h2 className="text-2xl font-semibold">What people reported</h2>
        <ul className="mt-4 divide-y border-y">
          {review.reports.map(({ reason, details, contact, createdAt, sealedKey }) => (
            <li key={createdAt} className="space-y-2 py-4">
              <p className="flex flex-wrap items-center gap-2">
                <StatusChip tone="bad">{REASONS[reason]}</StatusChip>
                <span className="text-sm text-muted-foreground">{formatDate(createdAt)}</span>
              </p>
              <p className="whitespace-pre-wrap break-words">{details ?? 'No details given.'}</p>
              <p className="break-words text-sm text-muted-foreground">
                {contact ? `Wants an answer at ${contact}. ` : 'Left no address. '}
                {sealedKey ? 'Shared the key of the file.' : 'Did not share the key.'}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <Look review={review} onOpened={onOpened} />
      <Decide review={review} onDecided={onDecided} />
    </div>
  );
}

function Look({ review, onOpened }: { review: ReviewResponse; onOpened: () => void }) {
  const [suspect, setSuspect] = useState<Suspect | null>(null);
  const key = useField(needed('Paste your report key.'));
  const { busy, error, run } = useTask();

  if (suspect) {
    const { metadata, file, text } = suspect;
    return (
      <section className="space-y-4">
        <FocusHeading>What is in the file</FocusHeading>
        <Facts
          facts={[
            { label: 'Name', value: <span className="break-all">{metadata.name}</span> },
            { label: 'Type', value: metadata.type || 'Not given' },
            { label: 'Size', value: formatSize(metadata.size) },
          ]}
        />
        {text !== null && (
          <pre
            data-testid="suspect-text"
            className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-secondary p-4 text-sm"
          >
            {text}
          </pre>
        )}
        <p className="border-l-4 border-highlight pl-4">
          It may be harmful. Save it only if you must, and never open it on a computer you care
          about. It is saved with the ending .suspect, so that nothing opens it by itself.
        </p>
        <Button
          variant="outline"
          onClick={() => {
            saveBlob(file, `${review.shareId}.suspect`);
          }}
        >
          Save the file
        </Button>
      </section>
    );
  }
  if (!review.canOpen) {
    return (
      <section>
        <h2 className="text-2xl font-semibold">The file itself</h2>
        <p className="mt-2 text-muted-foreground">
          You cannot open it, because nobody shared its key or our copy is already deleted. Without
          looking inside, you can stop the file but not block its sender.
        </p>
      </section>
    );
  }
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (key.complain()) return;
    void run(
      async () => {
        const found = await openSuspect(review, key.read());
        key.set('');
        setSuspect(found);
        onOpened();
      },
      (failure) =>
        failure instanceof NothingOpens
          ? 'That does not open it. Check that you pasted the whole REPORT_KEY. If you did, the reporter sent a wrong key.'
          : explain(failure),
    );
  };
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold">Look inside</h2>
      <p className="text-muted-foreground">
        A reporter shared the key of this file. Paste your REPORT_KEY from .env.production. It is
        used on this page only and never sent. Our copy is deleted soon after you opened it.
      </p>
      <form onSubmit={submit} noValidate className="max-w-lg space-y-4">
        <FormError message={error} />
        <PasswordField
          {...key.props}
          label="Report key"
          placeholder="AGE-SECRET-KEY-…"
          autoComplete="off"
        />
        <Button type="submit" busy={busy} disabled={!key.ready}>
          {busy ? 'Opening' : 'Open the file'}
        </Button>
      </form>
    </section>
  );
}

const CHOICES: { action: ReviewAction; title: string; text: string }[] = [
  {
    action: 'dismiss',
    title: 'Reject the report',
    text: 'Nothing is wrong. The file stays, and its reports are closed.',
  },
  {
    action: 'remove',
    title: 'Remove the file',
    text: 'The link stops at once. The sender can go on sending other files.',
  },
  {
    action: 'remove_and_block',
    title: 'Remove the file and block the sender',
    text: 'The sender can send nothing for a while, longer each time.',
  },
];

function Decide({ review, onDecided }: Omit<ReviewProps, 'onOpened'>) {
  const [action, setAction] = useState<ReviewAction | null>(null);
  const { busy, error, run } = useTask();
  return (
    <section>
      <fieldset>
        <legend className="text-2xl font-semibold">Your decision</legend>
        <div className="mt-4 space-y-3">
          {CHOICES.map(({ action: value, title, text }) => {
            const locked = value === 'remove_and_block' && !review.checked;
            return (
              <div
                key={value}
                className="relative flex gap-3 rounded-lg border border-input/60 p-4 has-checked:border-primary has-checked:bg-secondary"
              >
                <input
                  id={`decision-${value}`}
                  type="radio"
                  name="decision"
                  className="relative z-10 mt-1 size-4 shrink-0 accent-primary"
                  aria-describedby={`decision-${value}-note`}
                  disabled={locked}
                  checked={action === value}
                  onChange={() => {
                    setAction(value);
                  }}
                />
                <div>
                  {/* The label reaches over the whole card, so all of it can be pressed. */}
                  <label
                    htmlFor={`decision-${value}`}
                    className="font-medium after:absolute after:inset-0"
                  >
                    {title}
                  </label>
                  <p id={`decision-${value}-note`} className="text-sm text-muted-foreground">
                    {locked ? 'Only after you opened the file and saw it yourself.' : text}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-5 space-y-4">
        <FormError message={error} />
        <Button
          variant={action === 'dismiss' ? 'default' : 'destructive'}
          busy={busy}
          disabled={!action}
          onClick={() => {
            if (!action) return;
            void run(async () => {
              await api.decideReview(action);
              onDecided(action);
            });
          }}
        >
          Confirm and close
        </Button>
      </div>
    </section>
  );
}
