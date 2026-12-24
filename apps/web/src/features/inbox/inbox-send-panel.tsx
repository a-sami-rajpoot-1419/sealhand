import { type Bytes, checkInboxKey, CryptoError, INBOX_NOTE } from '@sealhand/crypto';
import { AppError, LIMITS } from '@sealhand/shared';
import { type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FileOrText, type Mode } from '@/components/file-or-text';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Seal } from '@/components/seal';
import { TextEntry } from '@/components/text-entry';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Working } from '@/components/working';
import { isEnded } from '@/features/send/ended';
import { problemWith } from '@/features/send/problem-with';
import { textAsFile, textProblem } from '@/features/send/text-problem';
import { useShareStatus } from '@/features/send/use-share-status';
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
  const [mode, setMode] = useState<Mode>('file');
  const [text, setText] = useState('');
  const [textError, setTextError] = useState<string | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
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
          setText('');
          setMessage('');
        }}
      />
    );
  }
  if (state.step === 'sealing' || state.step === 'uploading') {
    const sealing = state.step === 'sealing';
    return (
      <Working
        title={sealing ? `Sealing your ${mode}` : `Uploading the sealed ${mode}`}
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
    const note = { from: from.trim(), message: message.trim() };
    if (mode === 'file') {
      if (file) void send(file, note);
      return;
    }
    const found = textProblem(text);
    setTextError(found);
    if (found) textInput.current?.focus();
    // The text says it already, so there is no second message with it.
    else void send(textAsFile(text), { ...note, message: '' });
  };
  const sender = (
    <TextField
      label="Your name (optional)"
      autoComplete="name"
      maxLength={INBOX_NOTE.from}
      value={from}
      onValue={setFrom}
    />
  );
  const sendIt = (
    <>
      <p className="text-sm text-muted-foreground">
        Everything you type here is sealed too. We cannot read it.
      </p>
      <Button type="submit" size="lg" className="w-full">
        Seal and send
      </Button>
    </>
  );
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Seal seed={fingerprint} label="The seal of this inbox" className="size-20 shrink-0" />
        <p className="text-sm text-muted-foreground">
          The key matches the link. The owner sees this same seal, so you can compare it with them.
        </p>
      </div>
      <FormError message={state.step === 'failed' ? state.message : problem} />
      <FileOrText
        mode={mode}
        onMode={(next) => {
          reset();
          setMode(next);
          setProblem(null);
        }}
        file={
          file ? (
            <form onSubmit={submit} noValidate className="space-y-5">
              <ChosenFile
                file={file}
                onRemove={() => {
                  reset();
                  setFile(null);
                }}
              />
              {sender}
              <div>
                <Label htmlFor={`${id}-message`}>Message (optional)</Label>
                <textarea
                  id={`${id}-message`}
                  rows={3}
                  maxLength={INBOX_NOTE.message}
                  value={message}
                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-base"
                  onChange={(event) => {
                    setMessage(event.target.value);
                  }}
                />
              </div>
              {sendIt}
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
          )
        }
        text={
          <form onSubmit={submit} noValidate className="space-y-5">
            <TextEntry
              ref={textInput}
              value={text}
              error={textError}
              onValue={(value) => {
                setText(value);
                setTextError(null);
              }}
            />
            {sender}
            {sendIt}
          </form>
        }
      />
    </div>
  );
}

/** What the sender learns when an item is no longer in the inbox. */
const LEFT_INBOX = {
  expired: { title: 'Its time is over', text: 'It is no longer in their inbox.' },
  deleted: { title: 'No longer in their inbox', text: 'It was deleted there.' },
} as const;

function Delivered({ delivery, onAgain }: { delivery: Delivery; onAgain: () => void }) {
  const [takenBack, setTakenBack] = useState(false);
  const { busy, error, run } = useTask();
  const status = useShareStatus(delivery.id, delivery.manageToken, delivery.expiresAt);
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
          {status.opens > 0 ? 'They opened it before that. ' : 'They had not opened it. '}
          {text}
        </p>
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
      <p role="status" className="font-medium">
        {status && status.opens > 0 ? 'They have opened it.' : 'Not opened yet.'}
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
