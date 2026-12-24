import { AppError } from '@sealhand/shared';
import { type SubmitEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { HOME } from '@/components/back-link';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { createAccount, type OpenAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { EmailCode } from '@/features/account/email-code';
import { ProfileFields, useProfileFields } from '@/features/account/profile-fields';
import { RecoveryKeyCard } from '@/features/account/recovery-key-card';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { explain } from '@/lib/explain';

type Step =
  | { name: 'email' }
  | { name: 'exists' }
  | { name: 'password'; email: string }
  | { name: 'recovery'; email: string; account: OpenAccount; recoveryKey: string };

export function SignUpPage() {
  const { status, enter } = useAccount();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ name: 'email' });

  if (status === 'in' && step.name !== 'recovery') return <Navigate to="/account" replace />;

  return (
    <>
      <PageMeta path="/sign-up" />
      <Hero
        back={HOME}
        title="Keep track of what you send."
        lead="A free account sends files up to 50 MB, keeps them for up to 7 days, and shows you when they were opened."
      >
        {step.name === 'email' && (
          <div className="space-y-6">
            <EmailCode
              title="Create an account"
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
            </div>
          </div>
        )}
        {step.name === 'password' && (
          <SetUp
            email={step.email}
            onCreated={(account, recoveryKey) => {
              setStep({ name: 'recovery', email: step.email, account, recoveryKey });
            }}
          />
        )}
        {step.name === 'recovery' && (
          <RecoveryKeyCard
            recoveryKey={step.recoveryKey}
            email={step.email}
            onDone={() => {
              enter(step.email, step.account);
              void navigate('/account', { replace: true });
            }}
          />
        )}
      </Hero>
    </>
  );
}

/** The first try can succeed without us hearing back. The second try then finds the account. */
const explainCreate = (error: unknown): string =>
  error instanceof AppError && error.code === 'conflict'
    ? 'Your account already exists from your first try. Sign in with that password, then make a recovery key in Settings.'
    : explain(error);

interface SetUpProps {
  email: string;
  onCreated: (account: OpenAccount, recoveryKey: string) => void;
}

function SetUp({ email, onCreated }: SetUpProps) {
  const profile = useProfileFields();
  const password = useField((value) => passwordProblem(value, 'account', email));
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const about = profile.read();
    if (!about || password.complain()) return;
    void run(async () => {
      const { account, recoveryKey } = await createAccount(email, password.read(), about);
      onCreated(account, recoveryKey);
    }, explainCreate);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <FocusHeading>Set up your account</FocusHeading>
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
