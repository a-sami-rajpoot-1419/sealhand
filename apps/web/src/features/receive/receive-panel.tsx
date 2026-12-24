import type { PeekShareResponse } from '@sealhand/shared';
import { type ReactNode, type SubmitEvent, useRef, useState } from 'react';
import { Link } from 'react-router';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Seal } from '@/components/seal';
import { PasswordField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { formatDeadline, formatSize } from '@/lib/format';
import { waitText } from '@/lib/explain';
import { KeepLocked } from '@/components/keep-locked';
import { PaymentView } from '@/features/payment/payment-view';
import { TextView } from '@/components/text-view';
import { ReportFile } from '@/features/report/report-form';
import { type OpenedFile, type ReceiptState, type ReceiveState, useReceive } from './use-receive';

/** The link is known to be real by now. */
const REPORTABLE = new Set<ReceiveState['step']>(['ready', 'saved', 'text', 'payment', 'forged']);

interface ReceivePanelProps {
  shareId: string;
  secretText: string;
}

export function ReceivePanel({ shareId, secretText }: ReceivePanelProps) {
  const receive = useReceive(shareId, secretText);
  return (
    <>
      <Step {...receive} />
      {REPORTABLE.has(receive.state.step) && (
        <ReportFile target={{ id: shareId, secret: secretText, fileKey: receive.fileKey }} />
      )}
    </>
  );
}

function Step({
  state,
  receipt,
  open,
  fetchFile,
  checkAgain,
  saveAgain,
}: ReturnType<typeof useReceive>) {
  switch (state.step) {
    case 'checking':
      return (
        <p role="status" className="flex min-h-64 items-center text-lg text-muted-foreground">
          Checking the link
        </p>
      );
    case 'incomplete':
      return (
        <Message title="Part of this link is missing">
          The end of the link holds the key, and it was cut off. Copy the whole link again, or ask
          for it to be sent again.
        </Message>
      );
    case 'gone':
      return (
        <Message title="This link no longer works">
          It has expired, was already opened, was stopped by the sender, or ended after too many
          wrong passwords. Ask them for a new one.
        </Message>
      );
    case 'unreachable':
      return (
        <Message
          title="We could not check this link"
          action={<Button onClick={checkAgain}>Try again</Button>}
        >
          {state.message} The link has not been used.
        </Message>
      );
    case 'ready':
      return (
        <Ready
          share={state.share}
          busy={state.busy}
          error={state.error}
          onOpen={(password) => {
            void open(state.share, password);
          }}
        />
      );
    case 'downloading':
    case 'unsealing':
      return (
        <FileResult
          file={state.file}
          title={state.step === 'downloading' ? 'Downloading' : 'Breaking the seal'}
        >
          <progress
            className="sr-only"
            aria-label="Progress"
            value={Math.round(state.progress * 100)}
            max={100}
          />
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${Math.round(state.progress * 100)}%` }}
            />
          </div>
          <p className="text-muted-foreground">Keep this page open until it is done.</p>
        </FileResult>
      );
    case 'interrupted':
      return (
        <FileResult file={state.file} title="It is not here yet">
          <FormError message={state.message} />
          <p className="text-muted-foreground">
            Do not close or reload this page. You can still get it here for up to 30 minutes after
            opening the link.
          </p>
          <Button
            onClick={() => {
              void fetchFile();
            }}
          >
            Try the download again
          </Button>
        </FileResult>
      );
    case 'forged':
      return (
        <Message title="Do not use these payment details">
          The signature is wrong. They were changed after signing, or copied from another link. Do
          not pay. Contact the person on a number you already have.
        </Message>
      );
    case 'payment':
      return (
        <>
          <PaymentView payment={state.payment} />
          <ReceiptNote state={receipt} />
        </>
      );
    case 'text':
      return (
        <FileResult file={state.file} title="Here is the text">
          <TextView text={state.text} />
          <p className="text-muted-foreground">
            It is only on this page. Copy it before you close the page, because the link may not
            open again. Every character is as it was sealed.
          </p>
          <Button variant="secondary" onClick={saveAgain}>
            Save it as a file
          </Button>
          <ReceiptNote state={receipt} />
          <KeepLocked name={state.file.name} copy={state.copy} />
        </FileResult>
      );
    case 'saved':
      return (
        <FileResult file={state.file} title="Opened and saved">
          <p className="text-muted-foreground">
            Every byte matches what was sealed. The file is in your downloads.
          </p>
          <p className="text-muted-foreground">
            Compare this seal with the one the sender sees. If they look different, do not trust the
            file. A matching seal does not tell you who sent it.
          </p>
          <Button variant="secondary" onClick={saveAgain}>
            Save it again
          </Button>
          <ReceiptNote state={receipt} />
          <KeepLocked name={state.file.name} copy={state.copy} />
        </FileResult>
      );
  }
}

const RECEIPT_TEXT = {
  sending: 'Sending the receipt.',
  sent: 'The sender now has a signed receipt with the time you opened it.',
  failed: 'The receipt could not be delivered. The sender can still see that the link was used.',
} as const;

function ReceiptNote({ state }: { state: ReceiptState }) {
  if (state === 'none') return null;
  return (
    <p role="status" className="mt-6 text-sm text-muted-foreground">
      {RECEIPT_TEXT[state]}
    </p>
  );
}

interface MessageProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

function Message({ title, children, action }: MessageProps) {
  return (
    <div className="flex min-h-64 flex-col items-start justify-center">
      <FocusHeading>{title}</FocusHeading>
      <p className="mt-2 text-muted-foreground">{children}</p>
      <div className="mt-6">
        {action ?? (
          <Button asChild variant="secondary">
            <Link to="/">Send a file yourself</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

interface FileResultProps {
  file: OpenedFile;
  title: string;
  children: ReactNode;
}

function FileResult({ file, title, children }: FileResultProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-5">
        <Seal
          seed={file.digest}
          label="The seal for this file"
          className="seal-pressed size-24 shrink-0 drop-shadow-md sm:size-28"
        />
        <div className="min-w-0">
          <FocusHeading key={title}>{title}</FocusHeading>
          <p className="mt-1 text-muted-foreground">
            <span className="block break-words">{file.name}</span>
            <span className="block text-sm">{formatSize(file.size)}</span>
          </p>
        </div>
      </div>
      {children}
    </div>
  );
}

interface ReadyProps {
  share: PeekShareResponse;
  busy: boolean;
  error: string | null;
  onOpen: (password: string | null) => void;
}

function Ready({ share, busy, error, onOpen }: ReadyProps) {
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const needsPassword = share.passwordSalt !== null;

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (busy) return;
    if (needsPassword && !password) {
      setMissing(true);
      input.current?.focus();
      return;
    }
    onOpen(needsPassword ? password : null);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <FocusHeading>Something sealed is waiting</FocusHeading>
        <p className="mt-2 text-muted-foreground">
          About {formatSize(share.size)}. The link works for another{' '}
          {formatDeadline(share.expiresAt)}.
        </p>
      </div>
      {share.opensLeft === 1 && (
        <p className="border-l-4 border-highlight pl-4">
          This link opens once. Continue when you are on the device where you want it.
        </p>
      )}
      <FormError
        message={
          error ??
          (share.lockedForSeconds > 0
            ? `Too many wrong passwords. Try again in ${waitText(share.lockedForSeconds)}.`
            : null)
        }
      />
      {needsPassword && (
        <PasswordField
          ref={input}
          label="Password from the sender"
          autoComplete="off"
          value={password}
          error={missing ? 'Enter the password the sender gave you.' : null}
          onValue={(value) => {
            setPassword(value);
            setMissing(false);
          }}
        />
      )}
      <Button type="submit" size="lg" className="w-full" aria-disabled={busy}>
        {busy ? 'Opening' : 'Open it'}
      </Button>
      <p className="text-sm text-muted-foreground">
        A file goes to your downloads. A text or payment details appear on this page.
      </p>
      {share.receipt && (
        <p className="text-sm text-muted-foreground">
          The sender gets a signed receipt with the time you open it. It does not include your name
          or address.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Only open files you were expecting. We cannot see inside them, so we cannot check them for
        viruses.
      </p>
    </form>
  );
}
