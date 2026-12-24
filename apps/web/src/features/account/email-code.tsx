import { type SubmitEvent, useEffect, useState } from 'react';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { OPERATOR } from '@/content/site';
import { useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { cleanEmail, codeProblem, emailProblem } from '@/lib/checks';

const RESEND_SECONDS = 30;

interface EmailCodeProps {
  title: string;
  onVerified: (email: string, hasAccount: boolean) => void;
}

/** Proves someone can read an inbox. Used to sign up and to recover an account. */
export function EmailCode({ title, onVerified }: EmailCodeProps) {
  const email = useField(emailProblem);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (email.complain()) return;
    const address = cleanEmail(email.read());
    void run(async () => {
      await api.sendCode(address);
      setSentTo(address);
    });
  };

  if (sentTo) {
    return (
      <EnterCode
        email={sentTo}
        onVerified={onVerified}
        onChangeEmail={() => {
          setSentTo(null);
        }}
      />
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <FormError message={error} />
      <TextField
        {...email.props}
        label="Email"
        type="email"
        placeholder="ana@gmail.com"
        autoComplete="username"
        help="We send an 8-digit code to check that it is yours."
      />
      <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!email.ready}>
        {busy ? 'Sending' : 'Email me a code'}
      </Button>
    </form>
  );
}

interface EnterCodeProps {
  email: string;
  onVerified: EmailCodeProps['onVerified'];
  onChangeEmail: () => void;
}

function EnterCode({ email, onVerified, onChangeEmail }: EnterCodeProps) {
  const code = useField(codeProblem);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [resent, setResent] = useState(false);
  const { busy, error, run } = useTask();

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => {
      setWait(wait - 1);
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [wait]);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (code.complain()) return;
    void run(async () => {
      const { hasAccount } = await api.verifyCode(email, code.read().replace(/\s/g, ''));
      onVerified(email, hasAccount);
    });
  };

  const resend = (): void => {
    void run(async () => {
      await api.sendCode(email);
      setWait(RESEND_SECONDS);
      setResent(true);
      code.set('');
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <FocusHeading>Check your email</FocusHeading>
        <p className="mt-2 break-words text-muted-foreground">
          A code is on its way to {email}. It works for 15 minutes. The sender is called Sealhand.
        </p>
      </div>
      <FormError message={error} />
      <TextField
        {...code.props}
        label="8-digit code"
        placeholder="12345678"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={12}
        className="font-mono text-xl tracking-[0.2em]"
      />
      <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!code.ready}>
        {busy ? 'Checking' : 'Continue'}
      </Button>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={resend} disabled={wait > 0 || busy}>
          {wait > 0 ? `Send again in ${wait}s` : 'Send a new code'}
        </Button>
        <Button variant="ghost" onClick={onChangeEmail}>
          Use another email
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {resent && 'A new code is on its way. The old one no longer works.'}
      </p>
      <details className="border-t pt-4 text-sm">
        <summary className="cursor-pointer font-medium">No email after two minutes?</summary>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
          <li>
            Look in your spam folder for “Your Sealhand code”. The address ends in brevosend.com,
            the service that sends our emails.
          </li>
          <li className="break-words">Check that {email} is spelled right.</li>
          <li>Send a new code, or use another address.</li>
          <li className="break-words">
            We only learn that our mail service took the email, not that it arrived. If nothing
            helps, write to{' '}
            <a
              href={`mailto:${OPERATOR.email}`}
              className="text-foreground underline underline-offset-4"
            >
              {OPERATOR.email}
            </a>
            .
          </li>
        </ul>
      </details>
    </form>
  );
}
