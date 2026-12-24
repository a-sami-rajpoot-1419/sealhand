import { AppError } from '@sealhand/shared';
import { type ReactNode, type SubmitEvent, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { PasswordField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import {
  changePassword,
  deleteAccount,
  type OpenAccount,
  replaceRecoveryKey,
} from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { exportData } from '@/features/account/export-data';
import { RecoveryKeyCard } from '@/features/account/recovery-key-card';
import { UnlockForm } from '@/features/account/unlock-form';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { useTask } from '@/hooks/use-task';
import { saveBlob } from '@/lib/download';
import { explain } from '@/lib/explain';

const explainPassword = (error: unknown): string =>
  error instanceof AppError && error.code === 'invalid_credentials'
    ? 'That is not your current password.'
    : explain(error);

export function SettingsPage() {
  const { email, account } = useAccount();
  return (
    <>
      <PageMeta title="Settings" />
      <h1 className="mt-10 text-4xl font-semibold">Settings</h1>
      <p className="mt-2 break-words text-muted-foreground">Signed in as {email}</p>
      <div className="mt-8 divide-y border-y">
        {email && account ? (
          <>
            <ChangePassword email={email} account={account} />
            <NewRecoveryKey email={email} account={account} />
            <ExportData email={email} account={account} />
          </>
        ) : (
          <div className="py-8">
            <UnlockForm reason="Your account is locked because the page was reloaded. Enter your password to change these settings." />
          </div>
        )}
        <SignOut />
        {email && <DeleteAccount email={email} />}
      </div>
    </>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 py-8 md:grid-cols-2 md:gap-12">
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-1 text-muted-foreground">{text}</p>
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </section>
  );
}

interface OpenProps {
  email: string;
  account: OpenAccount;
}

function ChangePassword({ email, account }: OpenProps) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [problems, setProblems] = useState<{ current?: string; next?: string }>({});
  const [done, setDone] = useState(false);
  const { busy, error, run } = useTask();
  const currentInput = useRef<HTMLInputElement>(null);
  const nextInput = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    setDone(false);
    const weak = passwordProblem(next, 'account', email);
    if (!current || weak) {
      setProblems({
        ...(!current && { current: 'Enter your current password.' }),
        ...(weak && { next: weak }),
      });
      (current ? nextInput : currentInput).current?.focus();
      return;
    }
    void run(async () => {
      await changePassword(email, account, current, next);
      setCurrent('');
      setNext('');
      setDone(true);
    }, explainPassword);
  };

  return (
    <Section
      title="Password"
      text="Changing it signs you out on every other device. Your recovery key still works."
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <FormError message={error} />
        <PasswordField
          ref={currentInput}
          label="Current password"
          autoComplete="current-password"
          value={current}
          error={problems.current ?? null}
          onValue={(value) => {
            setCurrent(value);
            setProblems({});
          }}
        />
        <NewPasswordField
          ref={nextInput}
          label="New password"
          kind="account"
          email={email}
          value={next}
          error={problems.next ?? null}
          onValue={(value) => {
            setNext(value);
            setProblems({});
          }}
        />
        <Button type="submit" aria-disabled={busy}>
          {busy ? 'Changing' : 'Change password'}
        </Button>
        <p role="status" className="font-medium text-success empty:hidden">
          {done && 'Password changed.'}
        </p>
      </form>
    </Section>
  );
}

function NewRecoveryKey({ email, account }: OpenProps) {
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  return (
    <Section
      title="Recovery key"
      text="Make a new one if you lost yours or someone may have seen it. The old key stops working at once."
    >
      {recoveryKey ? (
        <RecoveryKeyCard
          recoveryKey={recoveryKey}
          email={email}
          onDone={() => {
            setRecoveryKey(null);
          }}
        />
      ) : (
        <ConfirmWithPassword
          button="Make a new recovery key"
          busyText="Making a new key"
          onConfirm={async (password) => {
            setRecoveryKey(await replaceRecoveryKey(email, account, password));
          }}
        />
      )}
    </Section>
  );
}

function ExportData({ email, account }: OpenProps) {
  const { busy, error, run } = useTask();
  return (
    <Section
      title="Your data"
      text="Save a file with your email and the details of everything you have sent, your inbox link and the payees you confirmed."
    >
      <FormError message={error} />
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => {
          void run(async () => {
            saveBlob(await exportData(email, account), 'sealhand-data.json');
          });
        }}
      >
        {busy ? 'Preparing' : 'Save my data'}
      </Button>
    </Section>
  );
}

function SignOut() {
  const { signOut } = useAccount();
  const { busy, error, run } = useTask();
  return (
    <Section title="Sign out" text="Do this when you use a computer that is not yours.">
      <FormError message={error} />
      <Button variant="outline" disabled={busy} onClick={() => void run(signOut)}>
        Sign out
      </Button>
    </Section>
  );
}

function DeleteAccount({ email }: { email: string }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  return (
    <Section
      title="Delete account"
      text="Your links stop at once, and your files and account are removed. This cannot be undone."
    >
      {asking ? (
        <ConfirmWithPassword
          destructive
          button="Delete my account for good"
          busyText="Deleting"
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={async (password) => {
            await deleteAccount(email, password);
            // That page forgets the session. Doing it here would redirect to sign in first.
            await navigate('/account-deleted', { replace: true, state: { deleted: true } });
          }}
        />
      ) : (
        <Button
          variant="outline"
          onClick={() => {
            setAsking(true);
          }}
        >
          Delete account
        </Button>
      )}
    </Section>
  );
}

interface ConfirmProps {
  button: string;
  busyText: string;
  destructive?: boolean;
  onConfirm: (password: string) => Promise<void>;
  onCancel?: () => void;
}

function ConfirmWithPassword({ button, busyText, destructive, onConfirm, onCancel }: ConfirmProps) {
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  const input = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!password) {
      setProblem('Enter your password to confirm.');
      input.current?.focus();
      return;
    }
    void run(() => onConfirm(password), explainPassword);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormError message={error} />
      <PasswordField
        ref={input}
        label="Your password"
        autoComplete="current-password"
        value={password}
        error={problem}
        onValue={(value) => {
          setPassword(value);
          setProblem(null);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant={destructive ? 'destructive' : 'default'}
          aria-disabled={busy}
        >
          {busy ? busyText : button}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
