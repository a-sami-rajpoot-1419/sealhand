import { checkPayee, type PayeeCheck, type SignedPayment } from '@sealhand/crypto';
import { useEffect, useState } from 'react';
import { ConfirmationWords } from '@/components/confirmation-words';
import { CopyField } from '@/components/copy-field';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { TextView } from '@/components/text-view';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/account-context';
import { UnlockForm } from '@/features/account/unlock-form';
import { runCrypto } from '@/lib/crypto-client';
import { explain } from '@/lib/explain';
import { formatDate } from '@/lib/format';
import { accountLines, KINDS } from './account-kinds';
import { loadPayees, savePayee, type SavedPayee } from './payees';

type Memory =
  | { status: 'loading' }
  /** Not signed in, or the person chose to go on without it. */
  | { status: 'unavailable'; reason: string | null }
  | { status: 'ready'; payees: SavedPayee[]; check: PayeeCheck };

function warningFor(check: PayeeCheck): string | null {
  switch (check.result) {
    case 'account_changed':
      return `The account is different from the one you confirmed on ${formatDate(check.before.confirmedAt)}. Changed account details are a common sign of fraud.`;
    case 'key_changed':
      return `You confirmed ${check.before.payee} on ${formatDate(check.before.confirmedAt)}, but these details are signed with a different key. Someone may be pretending to be them.`;
    case 'new':
    case 'same':
      return null;
  }
}

/** Details stay hidden until the six words match, or they equal ones confirmed before. */
export function PaymentView({ payment }: { payment: SignedPayment }) {
  const { status, account } = useAccount();
  const [skipped, setSkipped] = useState(false);
  const [memory, setMemory] = useState<Memory>({ status: 'loading' });
  const [answer, setAnswer] = useState<'match' | 'differ' | null>(null);
  const [notSaved, setNotSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    loadPayees(account, controller.signal).then(
      ({ payees, unreadable }) => {
        const check = checkPayee(payment, payees);
        const reason = 'Some of your earlier confirmations could not be read.';
        // Only good news needs a complete list. A warning stands on its own.
        if (unreadable > 0 && check.result === 'new') setMemory({ status: 'unavailable', reason });
        else setMemory({ status: 'ready', payees, check });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setMemory({ status: 'unavailable', reason: explain(error) });
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [account, payment]);

  if (status === 'checking') return <Checking />;
  if (status === 'in' && !account && !skipped) {
    return (
      <div className="space-y-5">
        <FocusHeading>Signed payment details</FocusHeading>
        <UnlockForm reason="Unlock your account to compare these with details you confirmed before." />
        <Button
          variant="ghost"
          onClick={() => {
            setSkipped(true);
          }}
        >
          Go on without comparing
        </Button>
      </div>
    );
  }
  if (account && memory.status === 'loading') return <Checking />;

  const check: PayeeCheck = memory.status === 'ready' ? memory.check : { result: 'new' };
  if (answer === 'differ') {
    return (
      <div className="space-y-4">
        <FocusHeading>Do not pay</FocusHeading>
        <p>
          Different words mean the details were not signed by the person you called, or were
          changed. Tell them, and ask for a new link.
        </p>
        <Button
          variant="outline"
          onClick={() => {
            setAnswer(null);
          }}
        >
          Compare again
        </Button>
      </div>
    );
  }
  if (answer === 'match' || check.result === 'same') {
    return (
      <Details
        payment={payment}
        note={
          check.result === 'same'
            ? `Same key and same account as you confirmed on ${formatDate(check.before.confirmedAt)}.`
            : 'You confirmed the six words with them.'
        }
        problem={notSaved}
      />
    );
  }

  const confirm = (): void => {
    setAnswer('match');
    if (!account || memory.status !== 'ready') return;
    savePayee(account, payment, memory.payees).catch((error: unknown) => {
      setNotSaved(
        `${explain(error)} We could not remember this payee, so next time you will be asked again.`,
      );
    });
  };
  return (
    <CheckWords
      payment={payment}
      warning={warningFor(check)}
      problem={memory.status === 'unavailable' ? memory.reason : null}
      onMatch={confirm}
      onDiffer={() => {
        setAnswer('differ');
      }}
    />
  );
}

function Checking() {
  return (
    <p role="status" className="flex min-h-64 items-center text-lg text-muted-foreground">
      Checking the signature
    </p>
  );
}

interface CheckWordsProps {
  payment: SignedPayment;
  warning: string | null;
  problem: string | null;
  onMatch: () => void;
  onDiffer: () => void;
}

function CheckWords({ payment, warning, problem, onMatch, onDiffer }: CheckWordsProps) {
  const [words, setWords] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { publicKey, payload, details } = payment;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    runCrypto('confirmationWords', { publicKey, payload }, { signal }).then(
      setWords,
      (e: unknown) => {
        if (!signal.aborted) setError(explain(e));
      },
    );
    return () => {
      controller.abort();
    };
  }, [publicKey, payload, attempt]);

  return (
    <div className="space-y-5">
      <FocusHeading>Call before you pay</FocusHeading>
      <FormError message={warning} />
      <FormError message={problem} />
      <p>
        These say they are for <strong className="break-words">{details.payee}</strong>. Call them
        on a number you already know, not one that came with this link. Ask them to read you their
        six words.
      </p>
      <div className="rounded-lg bg-secondary p-4" aria-busy={!words}>
        <h3 className="font-semibold">You should hear exactly this</h3>
        {words && <ConfirmationWords words={words} />}
        {!words && !error && (
          <p role="status" className="mt-3 text-muted-foreground">
            Working out the words
          </p>
        )}
        {error && (
          <div className="mt-3 space-y-3">
            <FormError message={error} />
            <Button
              variant="outline"
              onClick={() => {
                setError(null);
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          </div>
        )}
        <p className="mt-3 text-sm text-muted-foreground">
          Let them speak first. Do not read yours out.
        </p>
      </div>
      {words && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={onMatch}>All six words match</Button>
          <Button variant="outline" onClick={onDiffer}>
            They do not match
          </Button>
        </div>
      )}
    </div>
  );
}

interface DetailsProps {
  payment: SignedPayment;
  note: string;
  problem: string | null;
}

function Details({ payment, note, problem }: DetailsProps) {
  const { payee, account, amount, reference } = payment.details;
  const { title } = KINDS[account.kind];
  const lines = [
    { label: 'Name on the account', value: payee, long: false },
    ...accountLines(account),
    ...(amount ? [{ label: 'Amount', value: amount, long: false }] : []),
    ...(reference ? [{ label: 'Reference', value: reference, long: false }] : []),
  ];
  return (
    <div className="space-y-5">
      <div>
        <FocusHeading>Payment details for {payee}</FocusHeading>
        <p className="mt-1 font-medium text-success">{note}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {title}. Signed {formatDate(payment.signedAt)}.
        </p>
      </div>
      <FormError message={problem} />
      {account.kind === 'other' && (
        <p className="border-l-4 border-highlight pl-4">
          They described this in their own words, so we could not check it for typos.
        </p>
      )}
      {lines.map(({ label, value, long }) =>
        long ? (
          <div key={label}>
            <h3 className="mb-2 text-sm font-medium">{label}</h3>
            <TextView text={value} />
          </div>
        ) : (
          <CopyField key={label} label={label} value={value} short />
        ),
      )}
      <p className="text-sm text-muted-foreground">
        Copy these before you close the page, because the link may work only once. We cannot tell
        who owns the account, so check the name your bank shows.
      </p>
    </div>
  );
}
