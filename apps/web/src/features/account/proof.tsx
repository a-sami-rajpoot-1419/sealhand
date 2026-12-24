import { AppError } from '@sealhand/shared';
import { type ReactNode, type SubmitEvent, useState } from 'react';
import { FormError } from '@/components/form-error';
import { PasswordField, TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { allFine, type Field, useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { needed, secondFactorProblem } from '@/lib/checks';
import { explain } from '@/lib/explain';
import type { Proof } from './account-actions';
import { useAccount } from './account-context';

export const isCode = (error: unknown, ...codes: AppError['code'][]): boolean =>
  error instanceof AppError && codes.includes(error.code);

export function SecondFactorField({ field }: { field: Field }) {
  return (
    <TextField
      {...field.props}
      label="Code from your authenticator app"
      placeholder="123 456"
      autoComplete="one-time-code"
      autoCapitalize="none"
      spellCheck={false}
      maxLength={20}
      className="font-mono"
      help="Lost your phone? Use one of your backup codes instead."
    />
  );
}

/** The password again, and a code for people who use one. Asked before sensitive changes. */
export function useProof() {
  const { details } = useAccount();
  const [asked, setAsked] = useState(false);
  const password = useField(needed('Enter your password.'));
  const factor = useField(secondFactorProblem);
  const withFactor = asked || details?.authenticator === true;
  const fields = withFactor ? [password, factor] : [password];
  return {
    password,
    factor: withFactor ? factor : null,
    ready: fields.every((field) => field.ready),
    /** Null when something is missing, which is then shown. */
    read: (): Proof | null => {
      if (!allFine(...fields)) return null;
      return {
        password: password.read(),
        ...(withFactor && { secondFactor: factor.read() }),
      };
    },
    clear: () => {
      password.set('');
      factor.set('');
    },
    /** For useTask. Also shows the field for the code when only the server knew it is needed. */
    explain: (error: unknown): string => {
      if (isCode(error, 'second_factor_needed')) setAsked(true);
      if (isCode(error, 'invalid_second_factor')) factor.set('');
      return isCode(error, 'invalid_credentials')
        ? 'That is not your current password.'
        : explain(error);
    },
  };
}

export function ProofFields({
  proof,
  label = 'Your password',
}: {
  proof: ReturnType<typeof useProof>;
  label?: string;
}) {
  const { email } = useAccount();
  return (
    <>
      {/* Tells password managers whose password this is. */}
      <input type="email" autoComplete="username" value={email ?? ''} readOnly hidden />
      <PasswordField
        {...proof.password.props}
        label={label}
        placeholder="Your current password"
        autoComplete="current-password"
      />
      {proof.factor && <SecondFactorField field={proof.factor} />}
    </>
  );
}

interface ConfirmFormProps {
  button: string;
  busyText: string;
  destructive?: boolean;
  onConfirm: (proof: Proof) => Promise<void>;
  onCancel?: () => void;
  children?: ReactNode;
}

/** For a change that needs nothing but the proof. */
export function ConfirmForm({
  button,
  busyText,
  destructive = false,
  onConfirm,
  onCancel,
  children,
}: ConfirmFormProps) {
  const proof = useProof();
  const { busy, error, run } = useTask();
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const given = proof.read();
    if (given) void run(() => onConfirm(given), proof.explain);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {children}
      <FormError message={error} />
      <ProofFields proof={proof} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant={destructive ? 'destructive' : 'default'}
          busy={busy}
          disabled={!proof.ready}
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
