import { LIMITS } from '@sealhand/shared';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FileOrText, type Mode } from '@/components/file-or-text';
import { FormError } from '@/components/form-error';
import { TextEntry } from '@/components/text-entry';
import { Working } from '@/components/working';
import { useAccount } from '@/features/account/account-context';
import { formatSize } from '@/lib/format';
import {
  ACCOUNT_LIFETIMES,
  ANONYMOUS_LIFETIMES,
  DEFAULTS,
  type Draft,
  SealOptions,
} from './seal-options';
import { SentPanel } from './sent-panel';
import { problemWith } from './problem-with';
import { textProblem } from './text-problem';
import { useSend } from './use-send';

export function SendPanel() {
  const { state, send, reset } = useSend();
  const { status, account } = useAccount();
  const signedIn = status === 'in';
  const limit = LIMITS[signedIn ? 'account' : 'anonymous'].fileBytes;
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>('file');
  const [text, setText] = useState('');
  const [textError, setTextError] = useState<string | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Kept here so that cancelling or a failed upload does not lose what was typed.
  const [draft, setDraft] = useState<Draft>(DEFAULTS);

  const choose = (files: File[]): void => {
    const found = problemWith(files, limit);
    setProblem(found);
    if (!found && files[0]) setFile(files[0]);
  };

  const removeFile = (): void => {
    reset();
    setFile(null);
    setProblem(null);
  };

  const clear = (): void => {
    removeFile();
    setText('');
    setTextError(null);
    setDraft(DEFAULTS);
  };

  if (state.step === 'sent') {
    return <SentPanel sent={state.sent} again="Send something else" onAgain={clear} />;
  }

  if (state.step === 'sealing' || state.step === 'uploading') {
    const sealing = state.step === 'sealing';
    return (
      <Working
        title={sealing ? `Sealing your ${mode}` : `Uploading the sealed ${mode}`}
        detail={
          sealing
            ? 'This happens on your device. Nothing has been sent yet.'
            : 'Only the encrypted version leaves your device. Keep this page open.'
        }
        progress={state.progress}
        onCancel={reset}
      />
    );
  }

  const options = {
    draft,
    lifetimes: signedIn ? ACCOUNT_LIFETIMES : ANONYMOUS_LIFETIMES,
    onChange: (change: Partial<Draft>) => {
      setDraft((current) => ({ ...current, ...change }));
    },
  };
  const message = state.step === 'failed' ? state.message : problem;
  return (
    <div className="space-y-5">
      <FormError message={message} />
      {(file ?? mode === 'text') && signedIn && !account && (
        <p className="text-sm text-muted-foreground">
          Your account is locked since the page was reloaded, so this will be listed without a name
          or receipts.{' '}
          <Link to="/account" className="text-foreground underline">
            Unlock it first
          </Link>{' '}
          to get both.
        </p>
      )}
      <FileOrText
        mode={mode}
        onMode={(next) => {
          reset();
          setMode(next);
          setProblem(null);
        }}
        file={
          file ? (
            <SealOptions
              {...options}
              onSend={(chosen) => {
                void send({ file }, chosen);
              }}
            >
              <ChosenFile file={file} onRemove={removeFile} />
            </SealOptions>
          ) : (
            <FileDrop
              title="Choose a file to seal"
              detail={`Up to ${formatSize(limit)}${signedIn ? '' : ', no account needed'}.`}
              onFiles={choose}
            />
          )
        }
        text={
          <SealOptions
            {...options}
            onSend={(chosen) => {
              const found = textProblem(text);
              setTextError(found);
              if (found) textInput.current?.focus();
              else void send({ text }, chosen);
            }}
          >
            <TextEntry
              ref={textInput}
              value={text}
              error={textError}
              onValue={(value) => {
                setText(value);
                setTextError(null);
              }}
            />
          </SealOptions>
        }
      />
      {!signedIn && (
        <p className="text-sm text-muted-foreground">
          By sending something you agree to our{' '}
          <Link to="/legal/terms" className="text-foreground underline underline-offset-4">
            terms
          </Link>{' '}
          and{' '}
          <Link to="/legal/acceptable-use" className="text-foreground underline underline-offset-4">
            acceptable use rules
          </Link>
          .
        </p>
      )}
    </div>
  );
}
