import { type SubmitEvent, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { HOME } from '@/components/back-link';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { PasswordField, TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { signIn } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { missedKey } from '@/features/account/confirming';
import { isCode, SecondFactorField } from '@/features/account/proof';
import { allFine, useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { cleanEmail, emailProblem, needed, secondFactorProblem } from '@/lib/checks';

interface Entered {
  email: string;
  password: string;
}

const ENDED = {
  idle: 'You were signed out, because nothing happened for 15 minutes. Sign in to go on.',
  elsewhere:
    'You were signed out. Your session was over, or your password was changed on another device.',
} as const;

export function SignInPage() {
  const { status, email, ended } = useAccount();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  /** Right so far, but this account also wants a code. */
  const [entered, setEntered] = useState<Entered | null>(null);

  if (status === 'in') {
    // Whoever closed the page before saving the recovery key needs a new one before anything else.
    return <Navigate to={missedKey(email) ? '/account/settings' : (from ?? '/account')} replace />;
  }

  return (
    <>
      <PageMeta path="/sign-in" />
      <Hero
        back={HOME}
        title="Welcome back."
        lead="Your password unlocks your account on this device. It is never sent to us."
      >
        {entered ? (
          <EnterFactor
            entered={entered}
            onBack={() => {
              setEntered(null);
            }}
          />
        ) : (
          <>
            {ended && (
              <p role="status" className="mb-6 border-l-4 border-highlight pl-4">
                {ENDED[ended]}
              </p>
            )}
            <EnterPassword onFactorNeeded={setEntered} />
          </>
        )}
      </Hero>
    </>
  );
}

function EnterPassword({ onFactorNeeded }: { onFactorNeeded: (entered: Entered) => void }) {
  const { enter } = useAccount();
  const email = useField(emailProblem);
  const password = useField(needed('Enter your password.'));
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!allFine(email, password)) return;
    const entered = { email: cleanEmail(email.read()), password: password.read() };
    void run(async () => {
      try {
        enter(entered.email, await signIn(entered.email, { password: entered.password }));
      } catch (failure) {
        if (!isCode(failure, 'second_factor_needed')) throw failure;
        onFactorNeeded(entered);
      }
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <h2 className="text-2xl font-semibold">Sign in</h2>
      <FormError message={error} />
      <TextField
        {...email.props}
        label="Email"
        type="email"
        placeholder="ana@gmail.com"
        autoComplete="username"
      />
      <PasswordField
        {...password.props}
        label="Password"
        placeholder="Your password"
        autoComplete="current-password"
      />
      <Button
        type="submit"
        size="lg"
        className="w-full"
        busy={busy}
        disabled={!email.ready || !password.ready}
      >
        {busy ? 'Signing in' : 'Sign in'}
      </Button>
      <div className="flex flex-wrap justify-between gap-x-6 gap-y-2">
        <Link to="/recover" className="underline underline-offset-4">
          Forgot your password?
        </Link>
        <Link to="/sign-up" className="underline underline-offset-4">
          Create an account
        </Link>
      </div>
    </form>
  );
}

function EnterFactor({ entered, onBack }: { entered: Entered; onBack: () => void }) {
  const { enter } = useAccount();
  const factor = useField(secondFactorProblem);
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (factor.complain()) return;
    const { email, password } = entered;
    void run(async () => {
      enter(email, await signIn(email, { password, secondFactor: factor.read() }));
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <FocusHeading>One more step</FocusHeading>
        <p className="mt-2 text-muted-foreground">
          Open your authenticator app and enter the code it shows for Sealhand.
        </p>
      </div>
      <FormError message={error} />
      <SecondFactorField field={factor} />
      <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!factor.ready}>
        {busy ? 'Signing in' : 'Sign in'}
      </Button>
      <Button variant="ghost" onClick={onBack}>
        Use another account
      </Button>
    </form>
  );
}
