import { AppError, type ShareStatusResponse } from '@sealhand/shared';
import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/form-error';
import { StatusChip, type Tone } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import type { OpenAccount } from '@/features/account/account-actions';
import { isEnded } from '@/features/send/ended';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { explain } from '@/lib/explain';
import { formatDate, formatDeadline, formatSize } from '@/lib/format';
import { loadSentNotes, type SentNote } from './sent-notes';

/** `gone` means that the server no longer knows it, which happens some time after it ended. */
type Fate = ShareStatusResponse | 'gone' | null;

type Page = Awaited<ReturnType<typeof loadSentNotes>>;

async function askFate(note: SentNote, signal: AbortSignal): Promise<Fate> {
  try {
    return await api.shareStatus(note.id, note.manageToken, signal);
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') return 'gone';
    // A bad connection. The entry is shown without a state.
    return null;
  }
}

function describe(fate: Fate): { tone: Tone; text: string } | null {
  if (fate === null) return null;
  if (fate === 'gone') return { tone: 'plain', text: 'No longer in their inbox' };
  const opened = fate.opens > 0;
  if (isEnded(fate.state)) {
    return { tone: opened ? 'good' : 'plain', text: opened ? 'Opened, then deleted' : 'Ended' };
  }
  return opened ? { tone: 'good', text: 'Opened' } : { tone: 'attention', text: 'Not opened yet' };
}

/** Files this account delivered to somebody's inbox. Hidden while there are none. */
export function SentToInboxes({ account }: { account: OpenAccount }) {
  const [notes, setNotes] = useState<SentNote[]>([]);
  const [fates, setFates] = useState<ReadonlyMap<string, Fate>>(new Map());
  const [next, setNext] = useState<string | null>(null);
  const { busy, error, run, setError } = useTask();

  const show = useCallback(async (page: Page, before: string | null, signal: AbortSignal) => {
    const left = (): boolean => signal.aborted;
    if (left()) return;
    setNotes((list) => (before ? [...list, ...page.list] : page.list));
    setNext(page.next);
    // One after another, so a long list does not run into our own limits.
    for (const note of page.list) {
      const fate = await askFate(note, signal);
      if (left()) return;
      setFates((known) => new Map(known).set(note.id, fate));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadSentNotes(account, null, signal)
      .then((page) => show(page, null, signal))
      .catch((failure: unknown) => {
        if (!signal.aborted) setError(explain(failure));
      });
    return () => {
      controller.abort();
    };
  }, [account, show, setError]);

  if (notes.length === 0) return <FormError message={error} />;
  return (
    <section aria-labelledby="to-inboxes" className="space-y-4">
      <h2 id="to-inboxes" className="text-2xl font-semibold">
        Sent to an inbox
      </h2>
      <FormError message={error} />
      <ul className="divide-y border-y">
        {notes.map((note) => (
          <Row
            key={note.id}
            note={note}
            fate={fates.get(note.id) ?? null}
            onTakenBack={() => {
              setFates((known) => new Map(known).set(note.id, 'gone'));
            }}
            onForgotten={() => {
              setNotes((list) => list.filter(({ id }) => id !== note.id));
            }}
          />
        ))}
      </ul>
      {next && (
        <Button
          variant="outline"
          busy={busy}
          onClick={() => {
            const { signal } = new AbortController();
            void run(async () => {
              await show(await loadSentNotes(account, next, signal), next, signal);
            });
          }}
        >
          Show older ones
        </Button>
      )}
    </section>
  );
}

interface RowProps {
  note: SentNote;
  fate: Fate;
  onTakenBack: () => void;
  onForgotten: () => void;
}

function Row({ note, fate, onTakenBack, onForgotten }: RowProps) {
  const { busy, error, run } = useTask();
  const state = describe(fate);
  const live = fate !== null && fate !== 'gone' && !isEnded(fate.state);
  return (
    <li className="space-y-3 py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 basis-72 grow">
          <h3 className="break-words text-lg font-medium">{note.name}</h3>
          <p className="break-words text-sm text-muted-foreground">
            {formatSize(note.size)}, sent {formatDate(note.createdAt)}, to the inbox{' '}
            <span className="font-mono">{note.inbox.slice(0, 6)}…</span>
          </p>
          {note.message && (
            <p className="mt-2 break-words border-l-4 border-highlight pl-3 text-sm">
              {note.message}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {state && <StatusChip tone={state.tone}>{state.text}</StatusChip>}
          {live && <StatusChip tone="plain">{formatDeadline(note.expiresAt)} left</StatusChip>}
          {live ? (
            <Button
              variant="outline"
              size="sm"
              busy={busy}
              aria-label={`Take back ${note.name}`}
              onClick={() => {
                void run(async () => {
                  await api.revokeShare(note.id, note.manageToken);
                  onTakenBack();
                });
              }}
            >
              Take it back
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              busy={busy}
              aria-label={`Remove ${note.name} from this list`}
              onClick={() => {
                void run(async () => {
                  await api.removeSentNote(note.id);
                  onForgotten();
                });
              }}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
      <FormError message={error} />
    </li>
  );
}
