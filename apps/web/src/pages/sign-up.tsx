import { AppError } from '@sealhand/shared';
import { type SubmitEvent, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { HOME } from '@/components/back-link';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { createAccount, type OpenAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import {
  forgetConfirming,
  missedKey,
  readConfirming,
  saveConfirming,
} from '@/features/account/confirming';
import { EmailCode } from '@/features/account/email-code';
import { ProfileFields, useProfileFields } from '@/features/account/profile-fields';
import { RecoveryKeyCard } from '@/features/account/recovery-key-card';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { useField } from '@/hooks/use-field';
import { useHydrated } from '@/hooks/use-hydrated';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { explain } from '@/lib/explain';

type Step =
  | { name: 'email' }
  | { name: 'exists' }
  | { name: 'password'; email: string }
  | { name: 'recovery'; email: string; account: OpenAccount; recoveryKey: string };

export function SignUpPage() {
  const { status, email: signedInAs, enter } = useAccount();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ name: 'email' });

  const hydrated = useHydrated();
  /** Someone whose page closed between making the account and saving its key. */
  const unsaved = useMemo(() => {
    const found = hydrated ? readConfirming() : null;
    return found?.step === 'created' ? found.email : null;
  }, [hydrated]);
  const [startOver, setStartOver] = useState(false);

  if (status === 'in' && step.name !== 'recovery') {
    return <Navigate to={missedKey(signedInAs) ? '/account/settings' : '/account'} replace />;
  }

  /** Also ends the confirmation on the server, so nobody can go on with this address here. */
  const useAnother = async (): Promise<void> => {
    await api.signOut();
    forgetConfirming();
    setStep({ name: 'email' });
  };

  return (
    <>
      <PageMeta path="/sign-up" />
      <Hero
        back={HOME}
        title="Keep track of what you send."
        lead="A free account sends files up to 50 MB, keeps them for up to 7 days, and shows you when they were opened."
      >
        {step.name === 'email' && unsaved && !startOver && (
          <div className="space-y-6">
            <FocusHeading>Your account is ready</FocusHeading>
            <p className="break-words text-muted-foreground">
              But the page was closed before you saved your recovery key, and we cannot show that
              one again. Sign in as {unsaved}, and make a new key in your settings.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/sign-in">Sign in</Link>
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  forgetConfirming();
                  setStartOver(true);
                }}
              >
                Use another email
              </Button>
            </div>
          </div>
        )}
        {step.name === 'email' && (!unsaved || startOver) && (
          <div className="space-y-6">
            <EmailCode
              title="Create an account"
              page="sign-up"
              onVerified={(email, hasAccount) => {
                setStep(hasAccount ? { name: 'exists' } : { name: 'password', email });
              }}
            />
            <p className="text-muted-foreground">
              Already have one?{' '}
              <Link to="/sign-in" className="text-foreground underline underline-offset-4">
                Sign in
              </Link>
            </p>
          </div>
        )}
        {step.name === 'exists' && (
          <div className="space-y-6">
            <FocusHeading>You already have an account</FocusHeading>
            <p className="text-muted-foreground">
              Sign in with your password. If you have forgotten it, use your recovery key.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/sign-in">Sign in</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link to="/recover">Use my recovery key</Link>
              </Button>
              <AnotherEmail onUse={useAnother} />
            </div>
          </div>
        )}
        {step.name === 'password' && (
          <SetUp
            email={step.email}
            onAnother={useAnother}
            onCreated={(account, recoveryKey) => {
              saveConfirming({ email: step.email, step: 'created' });
              setStep({ name: 'recovery', email: step.email, account, recoveryKey });
            }}
          />
        )}
        {step.name === 'recovery' && (
          <RecoveryKeyCard
            recoveryKey={step.recoveryKey}
            email={step.email}
            onDone={() => {
              forgetConfirming();
              enter(step.email, step.account);
              void navigate('/account', { replace: true });
            }}
          />
        )}
      </Hero>
    </>
  );
}

function AnotherEmail({ onUse }: { onUse: () => Promise<void> }) {
  const { busy, error, run } = useTask();
  return (
    <>
      <Button
        variant="ghost"
        className="px-0 underline underline-offset-4"
        busy={busy}
        onClick={() => void run(onUse)}
      >
        Use another email
      </Button>
      <FormError message={error} />
    </>
  );
}

/** The first try can succeed without us hearing back. The second try then finds the account. */
const exists = (error: unknown): boolean => error instanceof AppError && error.code === 'conflict';
const explainCreate = (error: unknown): string =>
  exists(error)
    ? 'Your account already exists from your first try. Sign in with that password, then make a recovery key in Settings.'
    : explain(error);

interface SetUpProps {
  email: string;
  onAnother: () => Promise<void>;
  onCreated: (account: OpenAccount, recoveryKey: string) => void;
}

function SetUp({ email, onAnother, onCreated }: SetUpProps) {
  const [draft] = useState(readConfirming);
  const profile = useProfileFields(draft?.email === email ? draft : undefined);
  const password = useField((value) => passwordProblem(value, 'account', email));
  const { busy, error, run } = useTask();

  // Kept in this browser until the account is made. The password never is.
  const [first, last, country] = [profile.first.value, profile.last.value, profile.country];
  useEffect(() => {
    // Another tab may be further already.
    if (readConfirming()?.step === 'created') return;
    saveConfirming({ email, first, last, country });
  }, [email, first, last, country]);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const about = profile.read();
    if (!about || password.complain()) return;
    void run(
      async () => {
        const { account, recoveryKey } = await createAccount(email, password.read(), about);
        onCreated(account, recoveryKey);
      },
      (failure) => {
        if (exists(failure)) saveConfirming({ email, step: 'created' });
        return explainCreate(failure);
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <FocusHeading>Set up your account</FocusHeading>
        <div className="mt-2 flex flex-wrap items-center gap-x-2">
          <p className="break-words font-medium">{email}</p>
          <AnotherEmail onUse={onAnother} />
        </div>
        <p className="mt-2 text-muted-foreground">
          Your name and country are locked with your own key, so we cannot read them. Fields with a{' '}
          <span className="text-destructive">*</span> are needed.
        </p>
      </div>
      {/* Lets password managers save the right address with the new password. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <FormError message={error} />
      <ProfileFields fields={profile} />
      <NewPasswordField
        {...password.props}
        label="Password"
        kind="account"
        email={email}
        help="It also encrypts your account, so we never receive it and cannot reset it for you."
      />
      <p className="text-sm text-muted-foreground">
        By creating an account you agree to our{' '}
        <Link to="/legal/terms" className="text-foreground underline underline-offset-4">
          terms
        </Link>{' '}
        and{' '}
        <Link to="/legal/acceptable-use" className="text-foreground underline underline-offset-4">
          acceptable use rules
        </Link>
        . The{' '}
        <Link to="/legal/privacy" className="text-foreground underline underline-offset-4">
          privacy policy
        </Link>{' '}
        says what we store. We set one cookie, to keep you signed in.
      </p>
      <Button
        type="submit"
        size="lg"
        className="w-full"
        busy={busy}
        disabled={!profile.ready || !password.ready}
      >
        {busy ? 'Creating your account' : 'Create account'}
      </Button>
    </form>
  );
}
