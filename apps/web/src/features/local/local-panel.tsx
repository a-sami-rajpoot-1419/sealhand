import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import { ChosenFile } from '@/components/chosen-file';
import { FileDrop } from '@/components/file-drop';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { PasswordField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { allFine, useField } from '@/hooks/use-field';
import { Working } from '@/components/working';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { runCrypto, WorkerError } from '@/lib/crypto-client';
import { saveBlob, type StreamedDownload, streamedDownload } from '@/lib/download';
import { explain } from '@/lib/explain';
import { formatSize } from '@/lib/format';

type Mode = 'lock' | 'unlock';

const TEXT = {
  lock: {
    drop: 'Choose a file to lock',
    detail: 'It never leaves your device.',
    button: 'Lock and save',
    working: 'Locking your file',
    done: 'Locked and saved',
    after:
      'Look for the file ending in .age in your downloads. Open it here, or with any tool that supports age. Without the password nobody can, including us.',
  },
  unlock: {
    drop: 'Choose a locked file',
    detail: 'It ends in .age.',
    button: 'Unlock and save',
    working: 'Unlocking your file',
    done: 'Unlocked and saved',
    after: 'The original file is in your downloads, and every byte was checked.',
  },
} as const;

const outputName = (mode: Mode, name: string): string => {
  if (mode === 'lock') return `${name}.age`;
  return name.replace(/\.age$/i, '') || 'file';
};

interface LocalPanelProps {
  /** Where the finished file has to fit in memory. */
  maxBytes?: number;
}

/** What locking adds to a file is far less than this, so whatever was locked can be unlocked. */
const LOCKED_EXTRA_BYTES = 2 ** 20;

export function LocalPanel({ maxBytes = Infinity }: LocalPanelProps) {
  const [mode, setMode] = useState<Mode>('lock');
  return (
    <Tabs
      value={mode}
      onValueChange={(value) => {
        setMode(value === 'unlock' ? 'unlock' : 'lock');
      }}
    >
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="lock">Lock</TabsTrigger>
        <TabsTrigger value="unlock">Unlock</TabsTrigger>
      </TabsList>
      <TabsContent value="lock" className="mt-6">
        <LocalForm mode="lock" maxBytes={maxBytes} />
      </TabsContent>
      <TabsContent value="unlock" className="mt-6">
        <LocalForm mode="unlock" maxBytes={maxBytes + LOCKED_EXTRA_BYTES} />
      </TabsContent>
    </Tabs>
  );
}

type LocalState =
  | { step: 'choosing'; error: string | null }
  | { step: 'working'; progress: number }
  | { step: 'done' };

function LocalForm({ mode, maxBytes }: { mode: Mode; maxBytes: number }) {
  const text = TEXT[mode];
  const [file, setFile] = useState<File | null>(null);
  const password = useField((value) => {
    if (mode === 'lock') return passwordProblem(value, 'link');
    return value ? null : 'Enter the password.';
  });
  const [state, setState] = useState<LocalState>({ step: 'choosing', error: null });
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const start = async (chosen: File): Promise<void> => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const name = outputName(mode, chosen.name);
    let download: StreamedDownload | null = null;
    setState({ step: 'working', progress: 0 });
    try {
      download = await streamedDownload(name, () => {
        controller.abort(new WorkerError('download_lost'));
      });
      const port = download?.port ?? null;
      const result = await runCrypto(
        mode,
        { file: chosen, password: password.read(), port },
        {
          signal,
          transfer: port ? [port] : [],
          onStarted: () => download?.begin(),
          onProgress: (bytes) => {
            setState({ step: 'working', progress: chosen.size ? bytes / chosen.size : 1 });
          },
        },
      );
      download?.finish();
      if (result) saveBlob(result, name);
      setState({ step: 'done' });
    } catch (error) {
      download?.cancel();
      // Pressing Cancel aborts without a reason of ours. Anything else needs explaining.
      const cancelled = signal.aborted && !(error instanceof WorkerError);
      setState({ step: 'choosing', error: cancelled ? null : explain(error) });
    }
  };

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!file || !allFine(password)) return;
    void start(file);
  };

  const clear = (): void => {
    setFile(null);
    password.set('');
    setState({ step: 'choosing', error: null });
  };

  if (state.step === 'working') {
    return (
      <Working
        title={text.working}
        detail="This happens on your device. Nothing is uploaded. Keep this page open."
        progress={state.progress}
        onCancel={() => running.current?.abort()}
      />
    );
  }

  if (state.step === 'done') {
    return (
      <div className="flex min-h-64 flex-col items-start justify-center">
        <FocusHeading>{text.done}</FocusHeading>
        <p className="mt-2 text-muted-foreground">{text.after}</p>
        <Button className="mt-6" onClick={clear}>
          Choose another file
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <FormError message={state.error} />
      {file ? (
        <>
          <ChosenFile file={file} onRemove={clear} />
          {mode === 'lock' ? (
            <NewPasswordField
              {...password.props}
              label="Password"
              kind="link"
              help="It cannot be recovered if you lose it."
            />
          ) : (
            <PasswordField
              {...password.props}
              label="Password"
              placeholder="The one it was locked with"
              autoComplete="off"
            />
          )}
          <Button type="submit" size="lg" className="w-full" disabled={!password.ready}>
            {text.button}
          </Button>
        </>
      ) : (
        <FileDrop
          title={text.drop}
          detail={text.detail}
          onFiles={(files) => {
            const [first] = files;
            if (files.length > 1) {
              setState({ step: 'choosing', error: 'Choose one file at a time.' });
            } else if (first && first.size > maxBytes) {
              setState({
                step: 'choosing',
                error: `${first.name} is ${formatSize(first.size)}. The limit here is ${formatSize(maxBytes)}. The Sealhand website takes larger files.`,
              });
            } else if (first) {
              setFile(first);
              setState({ step: 'choosing', error: null });
            }
          }}
        />
      )}
    </form>
  );
}
