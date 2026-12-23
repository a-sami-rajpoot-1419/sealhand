import { type Bytes, checkInboxKey, CryptoError, INBOX_NOTE } from '@sealhand/crypto';
import { AppError, LIMITS } from '@sealhand/shared';
import { type SubmitEvent, useEffect, useId, useState } from 'react';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Seal } from '@/components/seal';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Working } from '@/components/working';
import { problemWith } from '@/features/send/problem-with';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { explain } from '@/lib/explain';
import { formatDeadline, formatSize } from '@/lib/format';
import { type Delivery, useInboxSend } from './use-inbox-send';

type Inbox =
  | { step: 'checking' }
  | { step: 'ready'; recipient: string; fingerprint: Bytes }
  | { step: 'gone' }
  /** The key from the server is not the one the link was made for. */
  | { step: 'wrong_key' }
  | { step: 'failed'; message: string };

function whatWentWrong(error: unknown): Inbox {
  if (error instanceof CryptoError) return { step: 'wrong_key' };
  if (error instanceof AppError && ['not_found', 'bad_request'].includes(error.code)) {
    return { step: 'gone' };
  }
  return { step: 'failed', message: explain(error) };
}

export function InboxSendPanel({ inbox, fragment }: { inbox: string; fragment: string }) {
  const [state, setState] = useState<Inbox>({ step: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const check = async (): Promise<Inbox> => {
      const { recipient } = await api.findInbox(inbox, signal);
      return { step: 'ready', recipient, fingerprint: await checkInboxKey(recipient, fragment) };
    };
    check()
      .catch(whatWentWrong)
      .then((next) => {
        if (!signal.aborted) setState(next);
      })
      // whatWentWrong turns every failure into something to show.
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [inbox, fragment, attempt]);

  switch (state.step) {
    case 'checking':
      return (
        <p role="status" className="flex min-h-64 items-center text-lg text-muted-foreground">
          Checking the inbox
        </p>
      );
    case 'ready':
      return <Send inbox={inbox} recipient={state.recipient} fingerprint={state.fingerprint} />;
    case 'gone':
      return (
        <div className="flex min-h-64 flex-col justify-center gap-3">
          <FocusHeading>This inbox is not here any more</FocusHeading>
          <p>Its owner may have replaced the link or switched it off. Ask them for a new one.</p>
        </div>
      );
    case 'wrong_key':
      return (
        <div className="flex min-h-64 flex-col justify-center gap-3">
          <FocusHeading>Do not send anything here</FocusHeading>
          <p>
            The key we were given does not match this link. Part of the link may be missing, or
            someone may be trying to read what you send. Ask the owner to send the link again.
          </p>
        </div>
      );
    case 'failed':
      return (
        <div className="flex min-h-64 flex-col items-start justify-center gap-4">
          <FormError message={state.message} />
          <Button
            variant="outline"
            onClick={() => {
              setState({ step: 'checking' });
              setAttempt((count) => count + 1);
            }}
          >
            Try again
          </Button>
        </div>
      );
  }
}

interface SendProps {
  inbox: string;
  recipient: string;
  fingerprint: Bytes;
}

function Send({ inbox, recipient, fingerprint }: SendProps) {
  const { state, send, reset } = useInboxSend(inbox, recipient);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [message, setMessage] = useState('');
  const id = useId();
  const limit = LIMITS.inbox.fileBytes;

  if (state.step === 'sent') {
    return (
      <Delivered
        delivery={state.delivery}
        onAgain={() => {
          reset();
          setFile(null);
          setMessage('');
        }}
      />
    );
  }
  if (state.step === 'sealing' || state.step === 'uploading') {
    const sealing = state.step === 'sealing';
    return (
      <Working
        title={sealing ? 'Sealing your file' : 'Uploading the sealed file'}
        detail={
          sealing
            ? 'This happens on your device. Nothing has been sent yet.'
            : 'Only the owner of this inbox can unlock it. Keep this page open.'
        }
        progress={state.progress}
        onCancel={reset}
      />
    );
  }

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (file) void send(file, { from: from.trim(), message: message.trim() });
  };
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Seal seed={fingerprint} label="The seal of this inbox" className="size-20 shrink-0" />
        <p className="text-sm text-muted-foreground">
          The key matches the link. The owner sees this same seal, so you can compare it with them.
        </p>
      </div>
      <FormError message={state.step === 'failed' ? state.message : problem} />
      {file ? (
        <form onSubmit={submit} noValidate className="space-y-5">
          <ChosenFile
            file={file}
            onRemove={() => {
              reset();
              setFile(null);
            }}
          />
          <TextField
            label="Your name (optional)"
            autoComplete="name"
            maxLength={INBOX_NOTE.from}
            value={from}
            onValue={setFrom}
          />
          <div>
            <Label htmlFor={`${id}-message`}>Message (optional)</Label>
            <textarea
              id={`${id}-message`}
              aria-describedby={`${id}-note`}
              rows={3}
              maxLength={INBOX_NOTE.message}
              value={message}
              className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-base"
              onChange={(event) => {
                setMessage(event.target.value);
              }}
            />
            <p id={`${id}-note`} className="mt-1.5 text-sm text-muted-foreground">
              Your name and message are sealed too. We cannot read them.
            </p>
          </div>
          <Button type="submit" size="lg" className="w-full">
            Seal and send
          </Button>
        </form>
      ) : (
        <FileDrop
          title="Choose a file to send"
          detail={`Up to ${formatSize(limit)}, no account needed.`}
          onFiles={(files) => {
            const found = problemWith(files, limit);
            setProblem(found);
            if (!found && files[0]) setFile(files[0]);
          }}
        />
      )}
    </div>
  );
}

function Delivered({ delivery, onAgain }: { delivery: Delivery; onAgain: () => void }) {
  const [takenBack, setTakenBack] = useState(false);
  const { busy, error, run } = useTask();
  const again = <Button onClick={onAgain}>Send another file</Button>;
  if (takenBack) {
    return (
      <div className="flex min-h-64 flex-col items-start justify-center gap-4">
        <FocusHeading key="taken-back">Taken back</FocusHeading>
        <p>The file is gone from their inbox. If they already saved it, they still have it.</p>
        {again}
      </div>
    );
  }
  return (
    <div className="flex min-h-64 flex-col items-start justify-center gap-4">
      <FocusHeading>Delivered</FocusHeading>
      <p>
        <strong className="break-words">{delivery.name}</strong> ({formatSize(delivery.size)}) is in
        their inbox for {formatDeadline(delivery.expiresAt)}. We do not notify them, so let them
        know yourself.
      </p>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        {again}
        <Button
          variant="outline"
          disabled={busy}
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
      <p className="text-sm text-muted-foreground">
        You can only take it back from here, so do it before you close this page.
      </p>
    </div>
  );
}
