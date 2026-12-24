import type { SubmitEvent } from 'react';
import { FormError } from '@/components/form-error';
import { PasswordField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { needed } from '@/lib/checks';
import { signIn } from './account-actions';
import { useAccount } from './account-context';

/** Reloading the page forgets the keys, so the password is needed to read them again. */
export function UnlockForm({ reason }: { reason: string }) {
  const { email, enter } = useAccount();
  const password = useField(needed('Enter your password.'));
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!email || password.complain()) return;
    void run(async () => {
      enter(email, await signIn(email, { password: password.read() }));
    });
  };

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-4 rounded-xl bg-secondary p-5">
      <p>{reason}</p>
      <input type="email" autoComplete="username" value={email ?? ''} readOnly hidden />
      <FormError message={error} />
      <PasswordField
        {...password.props}
        label="Password"
        placeholder="Your account password"
        autoComplete="current-password"
      />
      <Button type="submit" busy={busy} disabled={!password.ready}>
        {busy ? 'Unlocking' : 'Unlock'}
      </Button>
    </form>
  );
}
