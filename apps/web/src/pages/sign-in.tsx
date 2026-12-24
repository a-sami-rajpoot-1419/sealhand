import { email as emailSchema } from '@sealhand/shared';
import { type SubmitEvent, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { FormError } from '@/components/form-error';
import { HOME } from '@/components/back-link';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { PasswordField, TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { signIn } from '@/features/account/account-actions';
import { useAccount } from '@/features/account/account-context';
import { useTask } from '@/hooks/use-task';

export function SignInPage() {
  const { status, enter } = useAccount();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/account';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problems, setProblems] = useState<{ email?: string; password?: string }>({});
  const { busy, error, run } = useTask();
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  if (status === 'in') return <Navigate to={from} replace />;

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success || !password) {
      setProblems({
        ...(!parsed.success && { email: 'Enter a full email address, like name@example.com.' }),
        ...(!password && { password: 'Enter your password.' }),
      });
      (parsed.success ? passwordInput : emailInput).current?.focus();
      return;
    }
    void run(async () => {
      enter(parsed.data, await signIn(parsed.data, password));
    });
  };

  return (
    <>
      <PageMeta path="/sign-in" />
      <Hero
        back={HOME}
        title="Welcome back."
        lead="Your password unlocks your account on this device. It is never sent to us."
      >
        <form onSubmit={submit} noValidate className="space-y-6">
          <h2 className="text-2xl font-semibold">Sign in</h2>
          <FormError message={error} />
          <TextField
            ref={emailInput}
            label="Email"
            type="email"
            autoComplete="username"
            value={email}
            error={problems.email ?? null}
            onValue={(value) => {
              setEmail(value);
              setProblems({});
            }}
          />
          <PasswordField
            ref={passwordInput}
            label="Password"
            autoComplete="current-password"
            value={password}
            error={problems.password ?? null}
            onValue={(value) => {
              setPassword(value);
              setProblems({});
            }}
          />
          <Button type="submit" size="lg" className="w-full" aria-disabled={busy}>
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
      </Hero>
    </>
  );
}
