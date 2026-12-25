import { AppError, type CodePage } from '@sealhand/shared';
import { type ReactNode, type SubmitEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { OPERATOR } from '@/content/site';
import { useField } from '@/hooks/use-field';
import { useHydrated } from '@/hooks/use-hydrated';
import { useNow } from '@/hooks/use-now';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { cleanEmail, codeProblem, emailProblem } from '@/lib/checks';
import { useAccount } from './account-context';
import {
  CODE_LIFE_MS,
  type Confirming,
  type EmailLink,
  forgetConfirming,
  onConfirming,
  parseEmailLink,
  readConfirming,
  saveConfirming,
} from './confirming';

/** As long as our email service makes everyone wait before it sends to the same address again. */
const RESEND_MS = 60_000;

type OnVerified = (email: string, hasAccount: boolean) => void;

interface EmailCodeProps {
  title: string;
  page: NonNullable<CodePage>;
  onVerified: OnVerified;
}

/**
 * Proves someone can read an inbox. Used to sign up and to recover an account. It goes on where this
 * browser left off, and also takes the button in the email.
 */
export function EmailCode({ title, page, onVerified }: EmailCodeProps) {
  // Finished HTML is made for a first visit, and must first be shown like that.
  const hydrated = useHydrated();
  const { status } = useAccount();
  const [link, dropLink] = useEmailLink(hydrated);
  const kept = useMemo(() => (hydrated ? readConfirming() : null), [hydrated]);
  const [changed, setChanged] = useState<{ to: Confirming | null } | null>(null);
  /** A confirmation that the server no longer accepts. */
  const [over, setOver] = useState(false);
  const now = changed ? changed.to : kept;
  const change = (to: Confirming | null): void => {
    setOver(false);
    setChanged({ to });
  };

  useEffect(
    () =>
      onConfirming((to) => {
        setOver(false);
        setChanged({ to });
      }),
    [],
  );

  const finish: OnVerified = (email, hasAccount) => {
    dropLink();
    onVerified(email, hasAccount);
    saveConfirming({ email, step: 'confirmed' });
  };
  const sent = (email: string): void => {
    dropLink();
    change(saveConfirming({ email, step: 'code', sentAt: Date.now() }));
  };

  if (link) {
    // Confirming replaces the session, so first find out whether someone is signed in here.
    if (status === 'checking') return <p role="status">Checking your link</p>;
    return (
      <OpenLink
        link={link}
        page={page}
        askedHere={status === 'out' && now?.email === link.email && now.step !== 'created'}
        onVerified={finish}
        onSent={sent}
      />
    );
  }
  if (now?.step === 'confirmed' && !over) {
    return (
      <GoOn
        onVerified={onVerified}
        onOver={() => {
          setOver(true);
        }}
      />
    );
  }
  if (now?.step === 'code') {
    return (
      <WhileFresh
        since={now.sentAt}
        otherwise={<AskEmail title={title} page={page} start={now.email} onSent={sent} />}
      >
        <EnterCode
          key={now.email}
          email={now.email}
          sentAt={now.sentAt}
          page={page}
          onVerified={finish}
          onSent={sent}
          onChangeEmail={() => {
            forgetConfirming();
            change(null);
          }}
        />
      </WhileFresh>
    );
  }
  const start = now?.step === 'confirmed' ? now.email : undefined;
  return <AskEmail key={start} title={title} page={page} start={start} onSent={sent} />;
}

/**
 * The code from the button in the email. It leaves the address at once, so that it is not copied
 * along with it. A reload still finds it, until it was used.
 */
function useEmailLink(hydrated: boolean): [EmailLink | null, () => void] {
  const { hash, pathname, ...location } = useLocation();
  const state = location.state as { link?: EmailLink } | null;
  const navigate = useNavigate();
  const fresh = useMemo(() => (hydrated ? parseEmailLink(hash) : null), [hydrated, hash]);
  const link = fresh ?? state?.link ?? null;
  useEffect(() => {
    if (fresh) void navigate(pathname, { replace: true, state: { link: fresh } });
  }, [fresh, navigate, pathname]);
  const drop = (): void => {
    if (link) void navigate(pathname, { replace: true, state: null });
  };
  return [hydrated ? link : null, drop];
}

/** Shows something else once the code has run out, also while the page is open. */
function WhileFresh(props: { since: number; children: ReactNode; otherwise: ReactNode }) {
  return useNow(5000) - props.since < CODE_LIFE_MS ? props.children : props.otherwise;
}

interface AskEmailProps {
  title: string;
  page: EmailCodeProps['page'];
  /** The address from last time, for someone who comes back too late. */
  start?: string | undefined;
  onSent: (email: string) => void;
}

function AskEmail({ title, page, start, onSent }: AskEmailProps) {
  const email = useField(emailProblem, { initial: start ?? '' });
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (email.complain()) return;
    const address = cleanEmail(email.read());
    void run(async () => {
      await api.sendCode(address, page);
      onSent(address);
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {start && (
        <p role="status" className="border-l-4 border-highlight pl-4">
          Welcome back. More than 15 minutes have passed, so please confirm your email once more.
          Then you go on where you stopped.
        </p>
      )}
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

/** The address was confirmed before, here or in another tab. The server knows if that still counts. */
function GoOn({ onVerified, onOver }: { onVerified: OnVerified; onOver: () => void }) {
  const { error, busy, run } = useTask();
  const latest = useRef({ onVerified, onOver });
  useEffect(() => {
    latest.current = { onVerified, onOver };
  });
  const look = useMemo(
    () => () =>
      run(async () => {
        try {
          const { email, hasAccount } = await api.confirmed();
          latest.current.onVerified(email, hasAccount);
        } catch (failure) {
          if (!isRefusal(failure, 'unauthenticated')) throw failure;
          latest.current.onOver();
        }
      }),
    [run],
  );
  useEffect(() => {
    void look();
  }, [look]);

  if (!error) return <p role="status">Going on where you stopped</p>;
  return (
    <div className="space-y-6">
      <FormError message={error} />
      <Button onClick={() => void look()} busy={busy}>
        Try again
      </Button>
    </div>
  );
}

const isRefusal = (error: unknown, code: AppError['code']): boolean =>
  error instanceof AppError && error.code === code;

/** Uses the code. A second press of the same button finds it used, but this browser confirmed. */
async function confirm(email: string, code: string): Promise<boolean> {
  try {
    return (await api.verifyCode(email, code)).hasAccount;
  } catch (failure) {
    if (!isRefusal(failure, 'invalid_code')) throw failure;
    const before = await api.confirmed().catch(() => null);
    if (before?.email !== email) throw failure;
    return before.hasAccount;
  }
}

interface OpenLinkProps {
  link: EmailLink;
  page: EmailCodeProps['page'];
  /**
   * Whether this browser asked for the code. Only then is it used without another press: programs that
   * check emails open links too, and nobody should be led into a sign-up that someone else started.
   */
  askedHere: boolean;
  onVerified: OnVerified;
  onSent: (email: string) => void;
}

function OpenLink({ link, page, askedHere, onVerified, onSent }: OpenLinkProps) {
  const { busy, error, run } = useTask();
  const [refused, setRefused] = useState(false);
  const started = useRef(false);

  const use = (): void => {
    void run(async () => {
      try {
        onVerified(link.email, await confirm(link.email, link.code));
      } catch (failure) {
        setRefused(isRefusal(failure, 'invalid_code'));
        throw failure;
      }
    });
  };
  const useOnce = useRef(use);
  useEffect(() => {
    if (!askedHere || started.current) return;
    started.current = true;
    useOnce.current();
  }, [askedHere]);

  if (refused) {
    return (
      <div className="space-y-6">
        <FocusHeading>This button no longer works</FocusHeading>
        <p className="break-words text-muted-foreground">
          It works once, for 15 minutes, and only in the newest email. We can send a new one to{' '}
          {link.email}.
        </p>
        <FormError message={error} />
        <Button
          size="lg"
          busy={busy}
          onClick={() =>
            void run(async () => {
              await api.sendCode(link.email, page);
              onSent(link.email);
            })
          }
        >
          Send a new code
        </Button>
      </div>
    );
  }
  if (askedHere && !error) return <p role="status">Confirming your email</p>;
  return (
    <div className="space-y-6">
      <div>
        <FocusHeading>Is this your email?</FocusHeading>
        <p className="mt-2 break-words text-lg font-semibold">{link.email}</p>
        <p className="mt-2 text-muted-foreground">
          Go on only if you asked for this email yourself.
        </p>
      </div>
      <FormError message={error} />
      <Button size="lg" className="w-full" busy={busy} onClick={use}>
        {busy ? 'Confirming' : 'Yes, go on here'}
      </Button>
      <p className="text-sm text-muted-foreground">
        Did you start on another device? To go on there, type this code instead:{' '}
        <strong className="font-mono text-base text-foreground">{link.code}</strong>
      </p>
    </div>
  );
}

interface EnterCodeProps {
  email: string;
  sentAt: number;
  page: EmailCodeProps['page'];
  onVerified: OnVerified;
  onSent: (email: string) => void;
  onChangeEmail: () => void;
}

function EnterCode({ email, sentAt, page, onVerified, onSent, onChangeEmail }: EnterCodeProps) {
  const code = useField(codeProblem);
  const wait = Math.max(0, Math.ceil((sentAt + RESEND_MS - useNow(1000)) / 1000));
  const [resent, setResent] = useState(false);
  const { busy, error, run } = useTask();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (code.complain()) return;
    void run(async () => {
      onVerified(email, await confirm(email, code.read().replace(/\s/g, '')));
    });
  };

  const resend = (): void => {
    void run(async () => {
      await api.sendCode(email, page);
      onSent(email);
      setResent(true);
      code.set('');
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <FocusHeading>Check your email</FocusHeading>
        <p className="mt-2 break-words text-muted-foreground">
          A code is on its way to {email}. Type it here, or press the button in the email. It works
          for 15 minutes. The sender is called Sealhand.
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
