import { OTHER_MAX } from '@sealhand/crypto';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { SelectField } from '@/components/select-field';
import { TextArea } from '@/components/text-area';
import { TextField } from '@/components/text-field';
import { Working } from '@/components/working';
import { ACCOUNT_LIFETIMES, DEFAULTS, type Draft, SealOptions } from '@/features/send/seal-options';
import { SentPanel } from '@/features/send/sent-panel';
import { useSend } from '@/features/send/use-send';
import { type Kind, KINDS } from './account-kinds';
import { type PaymentText, validate } from './validate';

const EMPTY: PaymentText = { payee: '', amount: '', reference: '' };

const KIND_OPTIONS = Object.entries(KINDS).map(([value, { title }]) => ({ value, label: title }));

export function PaymentForm() {
  const { state, send, reset } = useSend();
  const [text, setText] = useState(EMPTY);
  const [kind, setKind] = useState<Kind>('iban');
  const [values, setValues] = useState<Record<string, string>>({});
  /** Fields that were left at least once. The others are still being filled in. */
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const [draft, setDraft] = useState<Draft>(DEFAULTS);
  const { details, problems } = validate(text, kind, values);

  if (state.step === 'sent') {
    return (
      <SentPanel
        sent={state.sent}
        again="Send other details"
        onAgain={() => {
          reset();
          setText(EMPTY);
          setValues({});
          setVisited(new Set());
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

  const visit = (names: string[]): void => {
    setVisited((now) => new Set([...now, ...names]));
  };
  /** Problems show once someone leaves a field, and from then on follow every letter. */
  const problemOf = (name: string): string | null =>
    visited.has(name) ? (problems[name] ?? null) : null;

  const textField = (
    name: keyof PaymentText,
    label: string,
    example: string,
    help?: string,
    required = false,
  ) => (
    <TextField
      label={label}
      name={name}
      placeholder={example}
      required={required}
      autoComplete="off"
      value={text[name]}
      error={problemOf(name)}
      help={help}
      onValue={(value) => {
        setText((now) => ({ ...now, [name]: value }));
      }}
      onBlur={() => {
        if (text[name]) visit([name]);
      }}
    />
  );

  return (
    <div className="space-y-5">
      <FormError message={state.step === 'failed' ? state.message : null} />
      <SealOptions
        draft={draft}
        lifetimes={ACCOUNT_LIFETIMES}
        onChange={(change) => {
          setDraft((now) => ({ ...now, ...change }));
        }}
        ready={details !== null}
        onSend={(options) => {
          if (details) void send({ payment: details }, options);
        }}
      >
        <div className="space-y-5">
          {textField('payee', 'Name on the account', 'Ana Khan', undefined, true)}
          <SelectField
            label="Kind of account"
            required
            value={kind}
            options={KIND_OPTIONS}
            onValue={(value) => {
              setKind(value as Kind);
              setVisited(new Set());
            }}
          />
          {KINDS[kind].fields.map(({ name, label, example, help, numeric, long }) => {
            const props = {
              label,
              name,
              placeholder: example,
              required: true,
              value: values[name] ?? '',
              error: problemOf(name),
              help,
              onValue: (value: string) => {
                setValues((now) => ({ ...now, [name]: value }));
              },
              onBlur: () => {
                if (values[name]) visit([name]);
              },
            };
            return long ? (
              <TextArea key={`${kind}-${name}`} {...props} maxLength={OTHER_MAX} rows={4} />
            ) : (
              <TextField
                key={`${kind}-${name}`}
                {...props}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                inputMode={numeric ? 'numeric' : 'text'}
                className="font-mono"
              />
            );
          })}
          {textField('amount', 'Amount (optional)', '1,250.00 EUR', 'With the currency.')}
          {textField('reference', 'Reference (optional)', 'Invoice 1042')}
        </div>
      </SealOptions>
    </div>
  );
}
