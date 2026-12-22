import { LIMITS } from '@sealhand/shared';
import { File as FileIcon, TriangleAlert, X } from 'lucide-react';
import { type SubmitEvent, useId, useRef, useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { FocusHeading } from '@/components/focus-heading';
import { Seal } from '@/components/seal';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { formatDeadline, formatSize } from '@/lib/format';
import { FileDrop } from './file-drop';
import { type SendOptions, type SentFile, useSend } from './use-send';

const LIMIT = LIMITS.anonymous.fileBytes;
const LIFETIMES = [
  { seconds: 3600, label: '1 hour' },
  { seconds: 6 * 3600, label: '6 hours' },
  { seconds: 24 * 3600, label: '24 hours' },
];
const MIN_PASSWORD = 8;

interface Draft {
  once: boolean;
  ageSeconds: number;
  protect: boolean;
  password: string;
}
const DEFAULTS: Draft = { once: true, ageSeconds: 24 * 3600, protect: false, password: '' };

function problemWith(files: File[]): string | null {
  const [file] = files;
  if (!file) return null;
  if (files.length > 1) return 'Send one file at a time. To send several, zip them first.';
  if (file.size > LIMIT) {
    return `${file.name} is ${formatSize(file.size)}. The limit is ${formatSize(LIMIT)}.`;
  }
  return null;
}

export function SendPanel() {
  const { state, send, reset } = useSend();
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Kept here so that cancelling or a failed upload does not lose what was typed.
  const [draft, setDraft] = useState<Draft>(DEFAULTS);

  const choose = (files: File[]): void => {
    const found = problemWith(files);
    setProblem(found);
    if (!found && files[0]) setFile(files[0]);
  };

  const clear = (): void => {
    reset();
    setFile(null);
    setProblem(null);
    setDraft(DEFAULTS);
  };

  if (state.step === 'sent') return <Sent sent={state.sent} onAgain={clear} />;

  if (state.step === 'sealing' || state.step === 'uploading') {
    return <Working step={state.step} progress={state.progress} onCancel={reset} />;
  }

  const message = state.step === 'failed' ? state.message : problem;
  return (
    <div className="space-y-5">
      {message && (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {file ? (
        <Options
          file={file}
          draft={draft}
          onChange={(change) => {
            setDraft((current) => ({ ...current, ...change }));
          }}
          onRemove={clear}
          onSend={(options) => {
            void send(file, options);
          }}
        />
      ) : (
        <FileDrop limitLabel={`Up to ${formatSize(LIMIT)}, no account needed.`} onFiles={choose} />
      )}
    </div>
  );
}

interface OptionsProps {
  file: File;
  draft: Draft;
  onChange: (change: Partial<Draft>) => void;
  onRemove: () => void;
  onSend: (options: SendOptions) => void;
}

function Options({ file, draft, onChange, onRemove, onSend }: OptionsProps) {
  const { once, ageSeconds, protect, password } = draft;
  const id = useId();
  const [tooShort, setTooShort] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (protect && password.length < MIN_PASSWORD) {
      setTooShort(true);
      passwordInput.current?.focus();
      return;
    }
    onSend({ password: protect ? password : null, once, ageSeconds });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div className="flex items-center gap-3 rounded-lg bg-secondary px-4 py-3">
        <FileIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1">
          <span className="block truncate font-medium">{file.name}</span>
          <span className="block text-sm text-muted-foreground">{formatSize(file.size)}</span>
        </p>
        <Button variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${file.name}`}>
          <X />
        </Button>
      </div>

      <fieldset>
        <legend className="text-base font-medium">Delete it after</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {LIFETIMES.map(({ seconds, label }) => (
            <label
              key={seconds}
              className="flex cursor-pointer items-center justify-center rounded-md border border-input/60 py-2.5 text-base has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
            >
              <input
                type="radio"
                name={`${id}-age`}
                className="sr-only"
                checked={ageSeconds === seconds}
                onChange={() => {
                  onChange({ ageSeconds: seconds });
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-4">
        <Setting
          id={`${id}-once`}
          title="Open once"
          detail="After one person opens it, the link stops working."
          checked={once}
          onChange={(on) => {
            onChange({ once: on });
          }}
        />
        <Setting
          id={`${id}-protect`}
          title="Add a password"
          detail="Tell them the password some other way, such as by phone."
          checked={protect}
          onChange={(on) => {
            onChange({ protect: on });
            setTooShort(false);
          }}
        />
        {protect && (
          <div>
            <Label htmlFor={`${id}-password`}>Password</Label>
            <Input
              ref={passwordInput}
              id={`${id}-password`}
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={password}
              aria-invalid={tooShort}
              aria-describedby={`${id}-password-help`}
              onChange={(event) => {
                onChange({ password: event.target.value });
                setTooShort(false);
              }}
              className="mt-2"
            />
            <p
              id={`${id}-password-help`}
              className={
                tooShort
                  ? 'mt-1.5 text-sm text-destructive'
                  : 'mt-1.5 text-sm text-muted-foreground'
              }
            >
              {tooShort
                ? `Use at least ${MIN_PASSWORD} characters.`
                : 'Three or four random words work well. We never see it and cannot recover it.'}
            </p>
          </div>
        )}
      </div>

      <Button type="submit" size="lg" className="w-full">
        Seal and get link
      </Button>
    </form>
  );
}

interface SettingProps {
  id: string;
  title: string;
  detail: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}

function Setting({ id, title, detail, checked, onChange }: SettingProps) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <Label htmlFor={id} className="text-base">
          {title}
        </Label>
        <p id={`${id}-detail`} className="mt-1 text-sm text-muted-foreground">
          {detail}
        </p>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-describedby={`${id}-detail`}
        className="mt-0.5"
      />
    </div>
  );
}

interface WorkingProps {
  step: 'sealing' | 'uploading';
  progress: number;
  onCancel: () => void;
}

function Working({ step, progress, onCancel }: WorkingProps) {
  const title = step === 'sealing' ? 'Sealing your file' : 'Uploading the sealed file';
  const percent = Math.round(progress * 100);
  return (
    <div className="flex min-h-64 flex-col justify-center">
      <FocusHeading key={title}>{title}</FocusHeading>
      <p className="mt-1 text-muted-foreground">
        {step === 'sealing'
          ? 'This happens on your device. Nothing has been sent yet.'
          : 'Only the encrypted version leaves your device. Keep this page open.'}
      </p>
      <progress className="sr-only" aria-label={title} value={percent} max={100} />
      <div aria-hidden className="mt-6 h-2 overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <Button variant="outline" className="mt-6 self-start" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

function Sent({ sent, onAgain }: { sent: SentFile; onAgain: () => void }) {
  const [removal, setRemoval] = useState<'none' | 'working' | 'done' | 'failed'>('none');

  const remove = (): void => {
    setRemoval('working');
    api.revokeShare(sent.id, sent.manageToken).then(
      () => {
        setRemoval('done');
      },
      () => {
        setRemoval('failed');
      },
    );
  };

  if (removal === 'done') {
    return (
      <div className="flex min-h-64 flex-col items-start justify-center">
        <FocusHeading>Link stopped</FocusHeading>
        <p className="mt-1 text-muted-foreground">
          Nobody can open {sent.name} with it any more, and the stored copy will be deleted.
        </p>
        <Button className="mt-6" onClick={onAgain}>
          Send another file
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-5">
        <Seal
          seed={sent.digest}
          label="The seal for this file"
          className="seal-pressed size-24 shrink-0 drop-shadow-md sm:size-28"
        />
        <div className="min-w-0">
          <FocusHeading>Sealed and ready</FocusHeading>
          <p className="mt-1 text-muted-foreground">
            <span className="block truncate">{sent.name}</span>
            <span className="block text-sm">{formatSize(sent.size)}</span>
          </p>
        </div>
      </div>

      <CopyField label="Send this link" value={sent.link} />

      <ul className="space-y-2 text-base text-muted-foreground">
        <li>
          {sent.options.once ? 'Works for one opening, ' : 'Works '}
          for the next {formatDeadline(sent.expiresAt)}.
        </li>
        {sent.options.password !== null ? (
          <li>Give them the password separately. Without it, the link opens nothing.</li>
        ) : (
          <li>Anyone with the whole link can open the file, so send it privately.</li>
        )}
        <li>They will see this same seal. If theirs looks different, it is not your file.</li>
      </ul>

      {removal === 'failed' && (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertDescription>
            The link is still active. Check your connection and try again.
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onAgain}>
          Send another file
        </Button>
        <Button variant="ghost" onClick={remove} disabled={removal === 'working'}>
          Stop this link
        </Button>
      </div>
    </div>
  );
}
