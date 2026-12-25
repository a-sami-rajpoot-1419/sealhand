import { CryptoError } from '@sealhand/crypto';
import { type SubmitEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { recoverAccount } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { forgetConfirming } from '@/features/account/confirming';
import { EmailCode } from '@/features/account/email-code';
import { isCode, SecondFactorField } from '@/features/account/proof';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import { allFine, useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { secondFactorProblem } from '@/lib/checks';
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
            page="recover"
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
                  forgetConfirming();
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

const KEY_TYPO = 'That recovery key has a typo or is incomplete. It has 40 letters and numbers.';

const recoveryKeyProblem = (value: string): string | null => {
  const clean = value.replace(/[\s-]/g, '');
  if (!clean) return 'Enter your recovery key.';
  return /^[a-z0-9]{40}$/i.test(clean) ? null : KEY_TYPO;
};

function ResetForm({ email }: { email: string }) {
  const { enter } = useAccount();
  const navigate = useNavigate();
  const recoveryKey = useField(recoveryKeyProblem);
  const password = useField((value) => passwordProblem(value, 'account', email));
  const factor = useField(secondFactorProblem);
  /** Only known after the key was right. */
  const [withFactor, setWithFactor] = useState(false);
  const { busy, error, run } = useTask();
  const fields = withFactor ? [recoveryKey, password, factor] : [recoveryKey, password];

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!allFine(...fields)) return;
    void run(
      async () => {
        const code = withFactor ? factor.read() : undefined;
        enter(email, await recoverAccount(recoveryKey.read(), password.read(), code));
        await navigate('/account', { replace: true });
      },
      (failure) => {
        if (isCode(failure, 'second_factor_needed')) setWithFactor(true);
        return failure instanceof CryptoError && failure.code === 'invalid_input'
          ? KEY_TYPO
          : explain(failure);
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <FocusHeading>Use your recovery key</FocusHeading>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <FormError message={error} />
      <TextField
        {...recoveryKey.props}
        label="Recovery key"
        placeholder="XXXX-XXXX-XXXX, and so on"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="font-mono"
        help="Capitals, spaces and dashes do not matter."
      />
      <NewPasswordField {...password.props} label="New password" kind="account" email={email} />
      {withFactor && <SecondFactorField field={factor} />}
      <Button
        type="submit"
        size="lg"
        className="w-full"
        busy={busy}
        disabled={!fields.every((field) => field.ready)}
      >
        {busy ? 'Recovering' : 'Set new password'}
      </Button>
      <p className="text-sm text-muted-foreground">
        This signs you out everywhere else. Your recovery key stays the same.
      </p>
    </form>
  );
}
