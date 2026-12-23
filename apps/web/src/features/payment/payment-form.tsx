import { type PaymentDetails, paymentDetails } from '@sealhand/crypto';
import { useId, useRef, useState } from 'react';
import { FormError } from '@/components/form-error';
import { TextField } from '@/components/text-field';
import { Label } from '@/components/ui/label';
import { Working } from '@/components/working';
import { ACCOUNT_LIFETIMES, DEFAULTS, type Draft, SealOptions } from '@/features/send/seal-options';
import { SentPanel } from '@/features/send/sent-panel';
import { useSend } from '@/features/send/use-send';
import { type Kind, KINDS } from './account-kinds';

const EMPTY = { payee: '', amount: '', reference: '' };

/** Checks every field and returns either the cleaned details or a message for each problem. */
function validate(text: typeof EMPTY, kind: Kind, values: Record<string, string>) {
  // Every field of the kind is present, so an empty one gets its own message.
  const account = Object.fromEntries(
    KINDS[kind].fields.map(({ name }) => [name, values[name] ?? '']),
  );
  const result = paymentDetails.safeParse({ ...text, account: { kind, ...account } });
  if (result.success) return { details: result.data, problems: {} };
  const problems: Record<string, string> = {};
  for (const { path, message } of result.error.issues) problems[String(path.at(-1))] ??= message;
  return { details: null, problems };
}

export function PaymentForm() {
  const { state, send, reset } = useSend();
  const [text, setText] = useState(EMPTY);
  const [kind, setKind] = useState<Kind>('iban');
  const [values, setValues] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Draft>(DEFAULTS);
  const fields = useRef<HTMLDivElement>(null);
  const id = useId();

  if (state.step === 'sent') {
    return (
      <SentPanel
        sent={state.sent}
        again="Send other details"
        onAgain={() => {
          reset();
          setText(EMPTY);
          setValues({});
          setDraft(DEFAULTS);
        }}
      />
    );
  }
  if (state.step === 'sealing' || state.step === 'uploading') {
    return (
      <Working
        title="Signing and sealing"
        detail="Your device signs the details with your own key, then locks them."
        progress={state.progress}
        onCancel={reset}
      />
    );
  }

  const fixed = (name: string): void => {
    setProblems((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== name)));
  };
  const textField = (name: keyof typeof EMPTY, label: string, help?: string) => (
    <TextField
      label={label}
      name={name}
      autoComplete="off"
      value={text[name]}
      error={problems[name] ?? null}
      help={help}
      onValue={(value) => {
        setText((now) => ({ ...now, [name]: value }));
        fixed(name);
      }}
    />
  );

  const passes = (check: PaymentDetails | null, found: Record<string, string>): boolean => {
    setProblems(found);
    if (check) return true;
    // Goes to the first problem in the order the fields are shown.
    const inputs = [...(fields.current?.querySelectorAll('input') ?? [])];
    inputs.find(({ name }) => found[name])?.focus();
    return false;
  };

  return (
    <div className="space-y-5">
      <FormError message={state.step === 'failed' ? state.message : null} />
      <SealOptions
        draft={draft}
        lifetimes={ACCOUNT_LIFETIMES}
        onChange={(change) => {
          setDraft((now) => ({ ...now, ...change }));
        }}
        onSend={(options) => {
          const { details, problems: found } = validate(text, kind, values);
          if (passes(details, found) && details) void send({ payment: details }, options);
        }}
      >
        <div ref={fields} className="space-y-5">
          {textField('payee', 'Name on the account')}
          <div>
            <Label htmlFor={`${id}-kind`}>Where the money goes</Label>
            <select
              id={`${id}-kind`}
              value={kind}
              className="mt-2 h-11 w-full rounded-md border border-input bg-card px-3 text-base"
              onChange={(event) => {
                setKind(event.target.value as Kind);
                setProblems({});
              }}
            >
              {Object.entries(KINDS).map(([value, { title }]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          {KINDS[kind].fields.map(({ name, label, numeric }) => (
            <TextField
              key={`${kind}-${name}`}
              label={label}
              name={name}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode={numeric ? 'numeric' : 'text'}
              className="font-mono"
              value={values[name] ?? ''}
              error={problems[name] ?? null}
              onValue={(value) => {
                setValues((now) => ({ ...now, [name]: value }));
                fixed(name);
              }}
            />
          ))}
          {textField('amount', 'Amount (optional)', 'With the currency, such as 1,250.00 EUR.')}
          {textField('reference', 'Reference (optional)', 'Such as an invoice number.')}
        </div>
      </SealOptions>
    </div>
  );
}
