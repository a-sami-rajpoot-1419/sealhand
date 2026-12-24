import { CryptoError } from '@sealhand/crypto';
import { type SubmitEvent, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { recoverAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { EmailCode } from '@/features/account/email-code';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { useTask } from '@/hooks/use-task';
import { explain } from '@/lib/explain';

type Step = { name: 'email' } | { name: 'none' } | { name: 'reset'; email: string };

export function RecoverPage() {
  const [step, setStep] = useState<Step>({ name: 'email' });
  return (
    <>
      <PageMeta path="/recover" />
      <Hero
        back={{ to: '/sign-in', label: 'Sign in' }}
        title="Get back into your account."
        lead="You need your email and the recovery key you saved when you signed up. Everything in your account stays as it was."
      >
        {step.name === 'email' && (
          <EmailCode
            title="First, confirm your email"
            onVerified={(email, hasAccount) => {
              setStep(hasAccount ? { name: 'reset', email } : { name: 'none' });
            }}
          />
        )}
        {step.name === 'none' && (
          <div className="space-y-6">
            <FocusHeading>No account uses that email</FocusHeading>
            <p className="text-muted-foreground">
              You may have signed up with a different address.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setStep({ name: 'email' });
                }}
              >
                Try another email
              </Button>
              <Button asChild variant="secondary">
                <Link to="/sign-up">Create an account</Link>
              </Button>
            </div>
          </div>
        )}
        {step.name === 'reset' && <ResetForm email={step.email} />}
      </Hero>
    </>
  );
}

function ResetForm({ email }: { email: string }) {
  const { enter } = useAccount();
  const navigate = useNavigate();
  const [recoveryKey, setRecoveryKey] = useState('');
  const [password, setPassword] = useState('');
  const [problems, setProblems] = useState<{ key?: string; password?: string }>({});
  const { busy, error, run } = useTask();
  const keyInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const weak = passwordProblem(password, 'account', email);
    if (!recoveryKey.trim() || weak) {
      setProblems({
        ...(!recoveryKey.trim() && { key: 'Enter your recovery key.' }),
        ...(weak && { password: weak }),
      });
      (recoveryKey.trim() ? passwordInput : keyInput).current?.focus();
      return;
    }
    void run(
      async () => {
        enter(email, await recoverAccount(recoveryKey, password));
        await navigate('/account', { replace: true });
      },
      (failure) =>
        failure instanceof CryptoError && failure.code === 'invalid_input'
          ? 'That recovery key has a typo or is incomplete. It has 40 letters and numbers.'
          : explain(failure),
    );
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <FocusHeading>Use your recovery key</FocusHeading>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <FormError message={error} />
      <TextField
        ref={keyInput}
        label="Recovery key"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="font-mono"
        value={recoveryKey}
        error={problems.key ?? null}
        help="Capitals, spaces and dashes do not matter."
        onValue={(value) => {
          setRecoveryKey(value);
          setProblems({});
        }}
      />
      <NewPasswordField
        ref={passwordInput}
        label="New password"
        kind="account"
        email={email}
        value={password}
        error={problems.password ?? null}
        onValue={(value) => {
          setPassword(value);
          setProblems({});
        }}
      />
      <Button type="submit" size="lg" className="w-full" aria-disabled={busy}>
        {busy ? 'Recovering' : 'Set new password'}
      </Button>
      <p className="text-sm text-muted-foreground">
        This signs you out everywhere else. Your recovery key stays the same.
      </p>
    </form>
  );
}
