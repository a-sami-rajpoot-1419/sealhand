import { LIMITS } from '@sealhand/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FormError } from '@/components/form-error';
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
import { useSend } from './use-send';

export function SendPanel() {
  const { state, send, reset } = useSend();
  const { status, account } = useAccount();
  const signedIn = status === 'in';
  const limit = LIMITS[signedIn ? 'account' : 'anonymous'].fileBytes;
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Kept here so that cancelling or a failed upload does not lose what was typed.
  const [draft, setDraft] = useState<Draft>(DEFAULTS);

  const choose = (files: File[]): void => {
    const found = problemWith(files, limit);
    setProblem(found);
    if (!found && files[0]) setFile(files[0]);
  };

  const clear = (): void => {
    reset();
    setFile(null);
    setProblem(null);
    setDraft(DEFAULTS);
  };

  if (state.step === 'sent') {
    return <SentPanel sent={state.sent} again="Send another file" onAgain={clear} />;
  }

  if (state.step === 'sealing' || state.step === 'uploading') {
    const sealing = state.step === 'sealing';
    return (
      <Working
        title={sealing ? 'Sealing your file' : 'Uploading the sealed file'}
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

  const message = state.step === 'failed' ? state.message : problem;
  return (
    <div className="space-y-5">
      <FormError message={message} />
      {file && signedIn && !account && (
        <p className="text-sm text-muted-foreground">
          Your account is locked since the page was reloaded, so this file will be listed without a
          name or receipts.{' '}
          <Link to="/account" className="text-foreground underline">
            Unlock it first
          </Link>{' '}
          to get both.
        </p>
      )}
      {file ? (
        <SealOptions
          draft={draft}
          lifetimes={signedIn ? ACCOUNT_LIFETIMES : ANONYMOUS_LIFETIMES}
          onChange={(change) => {
            setDraft((current) => ({ ...current, ...change }));
          }}
          onSend={(options) => {
            void send({ file }, options);
          }}
        >
          <ChosenFile file={file} onRemove={clear} />
        </SealOptions>
      ) : (
        <FileDrop
          title="Choose a file to seal"
          detail={`Up to ${formatSize(limit)}${signedIn ? '' : ', no account needed'}.`}
          onFiles={choose}
        />
      )}
      {!signedIn && (
        <p className="text-sm text-muted-foreground">
          By sending a file you agree to our{' '}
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
