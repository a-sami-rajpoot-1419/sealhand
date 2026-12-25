import { type ReactNode, type SubmitEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { FormError } from '@/components/form-error';
import { PageMeta } from '@/components/page-meta';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import {
  changeEmail,
  changePassword,
  deleteAccount,
  type OpenAccount,
  replaceRecoveryKey,
} from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { Authenticator } from '@/features/account/authenticator';
import { forgetConfirming, missedKey } from '@/features/account/confirming';
import { exportData } from '@/features/account/export-data';
import { ProfileForm } from '@/features/account/profile-fields';
import { ConfirmForm, ProofFields, useProof } from '@/features/account/proof';
import { RecoveryKeyCard } from '@/features/account/recovery-key-card';
import { UnlockForm } from '@/features/account/unlock-form';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { cleanEmail, codeProblem, emailProblem } from '@/lib/checks';
import { saveBlob } from '@/lib/download';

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
            <About account={account} />
            <ChangeEmail email={email} />
            <ChangePassword email={email} account={account} />
            <Section
              id="authenticator"
              title="Authenticator app"
              text="Asks for a code from your phone when you sign in, and before you change your email, password, recovery key or this setting. A stolen password is then not enough."
            >
              <Authenticator email={email} />
            </Section>
            <NewRecoveryKey email={email} account={account} />
            <ExportData account={account} />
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

interface SectionProps {
  id?: string;
  title: string;
  text: string;
  children: ReactNode;
}

function Section({ id, title, text, children }: SectionProps) {
  return (
    <section id={id} className="grid scroll-mt-6 gap-6 py-8 md:grid-cols-2 md:gap-12">
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-1 text-muted-foreground">{text}</p>
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </section>
  );
}

const Done = ({ children }: { children: string | false }) => (
  <p role="status" className="font-medium text-success empty:hidden">
    {children}
  </p>
);

interface OpenProps {
  email: string;
  account: OpenAccount;
}

function About({ account }: { account: OpenAccount }) {
  const { profile } = useAccount();
  return (
    <Section
      title="About you"
      text="Your name and country are locked with your own key. We cannot read them, and nobody you send to sees them."
    >
      {profile === undefined ? (
        <p role="status" className="text-muted-foreground">
          Loading
        </p>
      ) : (
        <ProfileForm account={account} {...(profile && { start: profile })} />
      )}
    </Section>
  );
}

function ChangeEmail({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <Section
      title="Email"
      text="You sign in with it, and need it to use your recovery key. We send a code to the new address to check that it is yours."
    >
      {open ? (
        <ChangeEmailForm
          email={email}
          onCancel={() => {
            setOpen(false);
          }}
          onChanged={() => {
            setOpen(false);
            setChanged(true);
          }}
        />
      ) : (
        <>
          <p className="break-words font-medium">{email}</p>
          <Button
            variant="outline"
            onClick={() => {
              setChanged(false);
              setOpen(true);
            }}
          >
            Change email
          </Button>
        </>
      )}
      <Done>{changed && 'Email changed.'}</Done>
    </Section>
  );
}

interface ChangeEmailFormProps {
  email: string;
  onCancel: () => void;
  onChanged: () => void;
}

function ChangeEmailForm({ email, onCancel, onChanged }: ChangeEmailFormProps) {
  const { refresh } = useAccount();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const next = useField((value) => {
    const problem = emailProblem(value);
    if (problem) return problem;
    return cleanEmail(value) === email ? 'That is the address you use now.' : null;
  });
  const code = useField(codeProblem);
  const proof = useProof();
  const { busy, error, run, setError } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!sentTo) {
      if (next.complain()) return;
      const address = cleanEmail(next.read());
      void run(async () => {
        await api.sendCode(address);
        setSentTo(address);
      });
      return;
    }
    if (code.complain()) return;
    const given = proof.read();
    if (!given) return;
    void run(async () => {
      await changeEmail(email, given, sentTo, code.read().replace(/\s/g, ''));
      await refresh();
      onChanged();
    }, proof.explain);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormError message={error} />
      {sentTo ? (
        <>
          <p className="break-words">
            We sent a code to <strong>{sentTo}</strong>. It works for 15 minutes.
          </p>
          <TextField
            {...code.props}
            label="8-digit code"
            placeholder="12345678"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={12}
            className="font-mono"
          />
          <ProofFields proof={proof} />
        </>
      ) : (
        <TextField
          {...next.props}
          label="New email"
          type="email"
          placeholder="ana@gmail.com"
          autoComplete="email"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          busy={busy}
          disabled={sentTo ? !code.ready || !proof.ready : !next.ready}
        >
          {sentTo ? (busy ? 'Changing' : 'Change to this email') : busy ? 'Sending' : 'Send a code'}
        </Button>
        {sentTo && (
          <Button
            variant="ghost"
            onClick={() => {
              setSentTo(null);
              code.set('');
              setError(null);
            }}
          >
            Use another address
          </Button>
        )}
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ChangePassword({ email, account }: OpenProps) {
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <Section
      title="Password"
      text="Changing it signs you out on every other device. Your recovery key still works."
    >
      {open ? (
        <ChangePasswordForm
          email={email}
          account={account}
          onCancel={() => {
            setOpen(false);
          }}
          onChanged={() => {
            setOpen(false);
            setChanged(true);
          }}
        />
      ) : (
        <Button
          variant="outline"
          onClick={() => {
            setChanged(false);
            setOpen(true);
          }}
        >
          Change password
        </Button>
      )}
      <Done>{changed && 'Password changed.'}</Done>
    </Section>
  );
}

interface ChangePasswordFormProps extends OpenProps {
  onCancel: () => void;
  onChanged: () => void;
}

function ChangePasswordForm({ email, account, onCancel, onChanged }: ChangePasswordFormProps) {
  const proof = useProof();
  const next = useField((value) => passwordProblem(value, 'account', email));
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const given = proof.read();
    if (!given || next.complain()) return;
    void run(async () => {
      await changePassword(email, account, given, next.read());
      onChanged();
    }, proof.explain);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormError message={error} />
      <ProofFields proof={proof} label="Current password" />
      <NewPasswordField {...next.props} label="New password" kind="account" email={email} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy} disabled={!proof.ready || !next.ready}>
          {busy ? 'Changing' : 'Save new password'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function NewRecoveryKey({ email, account }: OpenProps) {
  const [missed, setMissed] = useState(() => missedKey(email));
  const [asking, setAsking] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  return (
    <Section
      title="Recovery key"
      text="Make a new one if you lost yours or someone may have seen it. The old key stops working at once."
    >
      {missed && !recoveryKey && (
        <p className="border-l-4 border-highlight pl-4 font-medium">
          You never saved your first recovery key. Make a new one now, because without it a
          forgotten password cannot be replaced.
        </p>
      )}
      {recoveryKey ? (
        <RecoveryKeyCard
          recoveryKey={recoveryKey}
          email={email}
          onDone={() => {
            if (missed) forgetConfirming();
            setMissed(false);
            setRecoveryKey(null);
          }}
        />
      ) : asking ? (
        <ConfirmForm
          button="Make it now"
          busyText="Making a new key"
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={async (proof) => {
            setRecoveryKey(await replaceRecoveryKey(email, account, proof));
            setAsking(false);
          }}
        />
      ) : (
        <Button
          variant="outline"
          onClick={() => {
            setAsking(true);
          }}
        >
          Make a new recovery key
        </Button>
      )}
    </Section>
  );
}

function ExportData({ account }: { account: OpenAccount }) {
  const { busy, error, run } = useTask();
  const save = (as: 'table' | 'everything', name: string) => () => {
    void run(async () => {
      saveBlob(await exportData(account, as), name);
    });
  };
  return (
    <Section
      title="Export my data"
      text="The list of files you sent and received, for a spreadsheet. Or everything we store about you, including your name, your email and the payees you confirmed, for another program."
    >
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" busy={busy} onClick={save('table', 'sealhand-files.csv')}>
          Spreadsheet (CSV)
        </Button>
        <Button variant="outline" busy={busy} onClick={save('everything', 'sealhand-data.json')}>
          Everything (JSON)
        </Button>
      </div>
    </Section>
  );
}

function SignOut() {
  const { signOut } = useAccount();
  const { busy, error, run } = useTask();
  return (
    <Section
      title="Sign out"
      text="Do this when you use a computer that is not yours. We also do it for you after 15 minutes without activity."
    >
      <FormError message={error} />
      <Button variant="outline" busy={busy} onClick={() => void run(signOut)}>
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
        <ConfirmForm
          destructive
          button="Delete my account for good"
          busyText="Deleting"
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={async (proof) => {
            await deleteAccount(email, proof);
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
