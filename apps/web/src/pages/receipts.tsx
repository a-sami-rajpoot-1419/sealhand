import type { Checkpoint } from '@sealhand/shared';
import { useEffect, useRef, useState } from 'react';
import { FileDrop } from '@/components/file-drop';
import { FormError } from '@/components/form-error';
import { BackLink, HOME } from '@/components/back-link';
import { PageMeta } from '@/components/page-meta';
import { WhenReady } from '@/components/when-ready';
import { Button } from '@/components/ui/button';
import { checkProof, type ProofResult, recomputeLog } from '@/features/receipts/public-log';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

/** Far larger than any real receipt file. */
const MAX_PROOF_BYTES = 256 * 1024;

const PROVES = [
  'Someone who had the link unlocked the whole file, and it was the exact file that was sent.',
  'We recorded that at a certain time, and nobody has changed the record since the checkpoint.',
];
const DOES_NOT_PROVE = [
  'Who opened it. A receipt has no name in it.',
  'Anything against the sender. The sender has the same signing key, so they could make one too.',
  'That a file was never opened. A browser can be stopped before it sends a receipt.',
];

export function ReceiptsPage() {
  return (
    <>
      <PageMeta path="/receipts" />
      <div className="mx-auto w-full max-w-4xl space-y-16 px-5 py-14 sm:px-8">
        <div>
          <BackLink {...HOME} />
          <h1 className="text-4xl font-semibold sm:text-5xl">Check a receipt</h1>
          <p className="mt-4 max-w-prose text-lg text-muted-foreground">
            When someone opens a file, their browser can sign a receipt for the sender. We add it to
            a public log that covers every earlier entry, so we cannot quietly change the past.
          </p>
        </div>
        <WhenReady>
          <CheckFile />
        </WhenReady>
        <div className="grid gap-10 md:grid-cols-2">
          <Points title="What a receipt shows" points={PROVES} />
          <Points title="What it cannot show" points={DOES_NOT_PROVE} />
        </div>
        <Checkpoints />
      </div>
    </>
  );
}

function Points({ title, points }: { title: string; points: readonly string[] }) {
  return (
    <section className="border-t-4 border-highlight pt-5">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <ul className="mt-4 list-disc space-y-3 pl-5">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </section>
  );
}

const OUTCOMES: Record<ProofResult['result'], { title: string; text: string; good: boolean }> = {
  logged: {
    title: 'This receipt is genuine',
    text: 'The signature is right, and the receipt is in the public log.',
    good: true,
  },
  not_logged: {
    title: 'The signature is right, but the log is not checked',
    text: 'This file was saved before the next checkpoint. Save the receipt again to include it.',
    good: true,
  },
  not_in_log: {
    title: 'This receipt is not in the public log',
    text: 'It names a checkpoint that we never published. Do not rely on it.',
    good: false,
  },
  invalid: {
    title: 'This receipt was changed or forged',
    text: 'The signature or the log entry does not fit. Do not rely on it.',
    good: false,
  },
  not_a_receipt: {
    title: 'This is not a receipt file',
    text: 'Choose a file ending in .receipt.json, saved from your sent files.',
    good: false,
  },
};

function CheckFile() {
  const [proof, setProof] = useState<ProofResult | null>(null);
  const { busy, error, run } = useTask();
  const outcome = proof && OUTCOMES[proof.result];
  return (
    <section>
      <h2 className="sr-only">Check a receipt file</h2>
      <FileDrop
        title="Choose a receipt file"
        detail="It is checked in your browser and never uploaded."
        onFiles={([file]) => {
          if (!file) return;
          setProof(null);
          void run(async () => {
            const tooBig = file.size > MAX_PROOF_BYTES;
            setProof(tooBig ? { result: 'not_a_receipt' } : await checkProof(await file.text()));
          });
        }}
      />
      <div className="mt-5 space-y-3">
        <FormError message={error} />
        <div role="status">
          {busy && <p className="text-muted-foreground">Checking the receipt</p>}
          {outcome && (
            <>
              <h3
                className={`text-xl font-semibold ${outcome.good ? 'text-success' : 'text-destructive'}`}
              >
                {outcome.title}
              </h3>
              <p className="mt-1">{outcome.text}</p>
            </>
          )}
          {proof && 'statement' in proof && (
            <dl className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Recorded by us</dt>
              <dd>{formatDate(proof.recordedAt.toISOString())}</dd>
              <dt className="text-muted-foreground">Opener's clock</dt>
              <dd>{formatDate(proof.statement.openedAt)}</dd>
              <dt className="text-muted-foreground">Locked file, SHA-256</dt>
              <dd className="break-all font-mono text-sm">{proof.statement.digest}</dd>
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}

type Recheck = { entries: number; mismatch: number | null };

function Checkpoints() {
  const [checkpoints, setCheckpoints] = useState<Checkpoint[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState<Recheck | null>(null);
  const [seen, setSeen] = useState(0);
  const load = useTask();
  const recheck = useTask();
  const leaving = useRef(new AbortController());

  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => {
      controller.abort();
    };
  }, []);

  const { run } = load;
  useEffect(() => {
    void run(async () => {
      setCheckpoints((await api.listCheckpoints(null)).checkpoints);
      setCheckedAt(new Date().toISOString());
    });
  }, [run, attempt]);

  return (
    <section>
      <h2 className="text-2xl font-semibold">Public checkpoints</h2>
      <p className="mt-2 max-w-prose text-muted-foreground">
        Each one fixes every entry up to that number. Keep a copy of one. If the log is ever
        rewritten, your copy will no longer fit, and that is how you would catch us.
      </p>
      <p className="mt-3 max-w-prose text-muted-foreground">
        A new one appears within 15 minutes of a new receipt, and only then. On a quiet day the
        newest one can be older, because there is nothing new to fix.
        {checkedAt && ` You are seeing the log as it was on ${formatDate(checkedAt)}.`}
      </p>
      <div className="mt-6 space-y-5">
        {load.error && (
          <div className="space-y-4">
            <FormError message={load.error} />
            <Button
              variant="outline"
              onClick={() => {
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          </div>
        )}
        {!checkpoints && !load.error && (
          <p role="status" className="text-muted-foreground">
            Loading checkpoints
          </p>
        )}
        {checkpoints?.length === 0 && <p>There are no receipts in the log yet.</p>}
        {checkpoints && checkpoints.length > 0 && (
          <>
            <Button
              variant="outline"
              disabled={recheck.busy}
              onClick={() => {
                setDone(null);
                setSeen(0);
                void recheck.run(async () => {
                  setDone(await recomputeLog(checkpoints, leaving.current.signal, setSeen));
                });
              }}
            >
              {recheck.busy ? `Rechecked ${seen} entries` : 'Recheck the whole log'}
            </Button>
            <FormError message={recheck.error} />
            <p role="status" className="font-medium empty:hidden">
              {done &&
                (done.mismatch === null
                  ? `All ${done.entries} entries fit the checkpoints below.`
                  : `The log does not fit checkpoint ${done.mismatch}. It may have been changed.`)}
            </p>
            <ol className="divide-y border-y">
              {checkpoints.map(({ seq, head, createdAt }) => (
                <li key={seq} className="py-4">
                  <p>
                    <strong>Entry {seq}</strong>{' '}
                    <span className="text-muted-foreground">{formatDate(createdAt)}</span>
                  </p>
                  <p className="break-all font-mono text-sm">{head}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}
