import { LIMITS } from '@sealhand/shared';
import { useRef, useState } from 'react';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FileOrText, type Mode } from '@/components/file-or-text';
import { FormError } from '@/components/form-error';
import { PageLink } from '@/components/page-link';
import { TextEntry } from '@/components/text-entry';
import { Working } from '@/components/working';
import { useAccount } from '@/features/account/account-context';
import { Delivered } from '@/features/inbox/delivered';
import { EMPTY_NOTE, trimmed } from '@/features/inbox/note-fields';
import { useInboxSend } from '@/features/inbox/use-inbox-send';
import { parseInboxLink, useInboxTarget } from '@/features/inbox/use-inbox-target';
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
import { textAsFile, textProblem } from './text-problem';
import { ToInbox } from './to-inbox';
import { type SendOptions, useSend } from './use-send';

interface SendPanelProps {
  start?: Mode;
  /** Already filled in, for example with what was selected on another page. */
  startText?: string;
  /** Whether an inbox link can be used instead of making a new link. */
  inboxes?: boolean;
}

export function SendPanel({ start = 'file', startText = '', inboxes = true }: SendPanelProps) {
  const byLink = useSend();
  const byInbox = useInboxSend();
  const { status, account } = useAccount();
  const signedIn = status === 'in';
  const [toInbox, setToInbox] = useState(false);
  const [inboxLink, setInboxLink] = useState('');
  const [note, setNote] = useState(EMPTY_NOTE);
  const { lookup, again } = useInboxTarget(toInbox ? parseInboxLink(inboxLink) : null);
  const state = toInbox ? byInbox.state : byLink.state;
  const limit = LIMITS[toInbox ? 'inbox' : signedIn ? 'account' : 'anonymous'].fileBytes;
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>(start);
  const [text, setText] = useState(startText);
  const [textError, setTextError] = useState<string | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Kept here so that cancelling or a failed upload does not lose what was typed.
  const [draft, setDraft] = useState<Draft>(DEFAULTS);

  const reset = (): void => {
    byLink.reset();
    byInbox.reset();
  };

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
    setToInbox(false);
    setInboxLink('');
    setNote(EMPTY_NOTE);
  };

  if (state.step === 'sent') {
    return 'sent' in state ? (
      <SentPanel sent={state.sent} again="Send something else" onAgain={clear} />
    ) : (
      <Delivered delivery={state.delivery} onAgain={clear} />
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
            : 'Only the encrypted version leaves your device. Keep this page open.'
        }
        progress={state.progress}
        onCancel={reset}
      />
    );
  }

  const tooLarge = file && file.size > limit ? problemWith([file], limit) : null;
  const seal = (content: { file: File } | { text: string }, chosen: SendOptions): void => {
    if (!toInbox) {
      void byLink.send(content, chosen);
      return;
    }
    if (lookup?.step !== 'ready') return;
    const isFile = 'file' in content;
    const withNote = trimmed(isFile ? note : { ...note, message: '' });
    void byInbox.send(lookup.target, isFile ? content.file : textAsFile(content.text), withNote);
  };

  const options = {
    draft,
    lifetimes: signedIn ? ACCOUNT_LIFETIMES : ANONYMOUS_LIFETIMES,
    onChange: (change: Partial<Draft>) => {
      setDraft((current) => ({ ...current, ...change }));
    },
    ...(inboxes && {
      toInbox: {
        on: toInbox,
        ready: lookup?.step === 'ready',
        onToggle: (on: boolean) => {
          reset();
          setToInbox(on);
        },
        fields: (
          <ToInbox
            link={inboxLink}
            lookup={lookup}
            note={note}
            withMessage={mode === 'file'}
            onLink={setInboxLink}
            onNote={setNote}
            onAgain={again}
          />
        ),
      },
    }),
  };
  const message = state.step === 'failed' ? state.message : (tooLarge ?? problem);
  return (
    <div className="space-y-5">
      <FormError message={message} />
      {(file ?? mode === 'text') && signedIn && !account && (
        <p className="text-sm text-muted-foreground">
          Your account is locked since the page was reloaded, so this will be listed without a name
          or receipts.{' '}
          <PageLink to="/account" className="text-foreground underline">
            Unlock it first
          </PageLink>{' '}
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
              ready={!tooLarge}
              onSend={(chosen) => {
                seal({ file }, chosen);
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
            ready={text.trim() !== ''}
            onSend={(chosen) => {
              const found = textProblem(text);
              setTextError(found);
              if (found) textInput.current?.focus();
              else seal({ text }, chosen);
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
          <PageLink to="/legal/terms" className="text-foreground underline underline-offset-4">
            terms
          </PageLink>{' '}
          and{' '}
          <PageLink
            to="/legal/acceptable-use"
            className="text-foreground underline underline-offset-4"
          >
            acceptable use rules
          </PageLink>
          .
        </p>
      )}
    </div>
  );
}
