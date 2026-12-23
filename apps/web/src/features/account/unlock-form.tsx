import { type SubmitEvent, useRef, useState } from 'react';
import { FormError } from '@/components/form-error';
import { PasswordField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { useTask } from '@/hooks/use-task';
import { signIn } from './account-actions';
import { useAccount } from './account-context';

/** Reloading the page forgets the keys, so the password is needed to read them again. */
export function UnlockForm({ reason }: { reason: string }) {
  const { email, enter } = useAccount();
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  const input = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!email) return;
    if (!password) {
      setProblem('Enter your password.');
      input.current?.focus();
      return;
    }
    void run(async () => {
      enter(email, await signIn(email, password));
    });
  };

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-4 rounded-xl bg-secondary p-5">
      <p>{reason}</p>
      <input type="email" autoComplete="username" value={email ?? ''} readOnly hidden />
      <FormError message={error} />
      <PasswordField
        ref={input}
        label="Password"
        autoComplete="current-password"
        value={password}
        error={problem}
        onValue={(value) => {
          setPassword(value);
          setProblem(null);
        }}
      />
      <Button type="submit" aria-disabled={busy}>
        {busy ? 'Unlocking' : 'Unlock'}
      </Button>
    </form>
  );
}
