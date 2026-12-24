import { LIMITS } from '@sealhand/shared';
import { type SubmitEvent, useRef, useState } from 'react';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FileOrText, type Mode } from '@/components/file-or-text';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { TextEntry } from '@/components/text-entry';
import { Button } from '@/components/ui/button';
import { Working } from '@/components/working';
import { problemWith } from '@/features/send/problem-with';
import { textAsFile, textProblem } from '@/features/send/text-problem';
import { formatSize } from '@/lib/format';
import { Delivered } from './delivered';
import { CheckedInbox, EMPTY_NOTE, NoteFields, trimmed } from './note-fields';
import { useInboxSend } from './use-inbox-send';
import { type InboxTarget, useInboxTarget } from './use-inbox-target';

export function InboxSendPanel({ inbox, fragment }: { inbox: string; fragment: string }) {
  const { lookup, again } = useInboxTarget({ id: inbox, fragment });
  const state = lookup ?? { step: 'checking' };

  switch (state.step) {
    case 'checking':
      return (
        <p role="status" className="flex min-h-64 items-center text-lg text-muted-foreground">
          Checking the inbox
        </p>
      );
    case 'ready':
      return <Send target={state.target} />;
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
          <Button variant="outline" onClick={again}>
            Try again
          </Button>
        </div>
      );
  }
}

function Send({ target }: { target: InboxTarget }) {
  const { state, send, reset } = useInboxSend();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>('file');
  const [text, setText] = useState('');
  const [textError, setTextError] = useState<string | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState(EMPTY_NOTE);
  const limit = LIMITS.inbox.fileBytes;

  if (state.step === 'sent') {
    return (
      <Delivered
        delivery={state.delivery}
        onAgain={() => {
          reset();
          setFile(null);
          setText('');
          setNote((now) => ({ ...now, message: '' }));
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
    if (mode === 'file') {
      if (file) void send(target, file, trimmed(note));
      return;
    }
    const found = textProblem(text);
    setTextError(found);
    if (found) textInput.current?.focus();
    // The text says it already, so there is no second message with it.
    else void send(target, textAsFile(text), { ...trimmed(note), message: '' });
  };
  const sendIt = (ready: boolean) => (
    <Button type="submit" size="lg" className="w-full" disabled={!ready}>
      Seal and send
    </Button>
  );
  return (
    <div className="space-y-6">
      <CheckedInbox target={target} />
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
              <NoteFields note={note} withMessage onNote={setNote} />
              {sendIt(true)}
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
            <NoteFields note={note} withMessage={false} onNote={setNote} />
            {sendIt(text.trim() !== '')}
          </form>
        }
      />
    </div>
  );
}
