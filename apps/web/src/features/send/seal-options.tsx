import { type ReactNode, type SubmitEvent, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { NewPasswordField } from '@/features/password/new-password-field';
import { passwordProblem } from '@/features/password/password-rules';
import type { SendOptions } from './use-send';

const HOUR = 3600;
export const ANONYMOUS_LIFETIMES = [
  { seconds: HOUR, label: '1 hour' },
  { seconds: 6 * HOUR, label: '6 hours' },
  { seconds: 24 * HOUR, label: '24 hours' },
];
export const ACCOUNT_LIFETIMES = [
  { seconds: HOUR, label: '1 hour' },
  { seconds: 24 * HOUR, label: '1 day' },
  { seconds: 7 * 24 * HOUR, label: '7 days' },
];

export interface Draft {
  once: boolean;
  ageSeconds: number;
  protect: boolean;
  password: string;
}
export const DEFAULTS: Draft = { once: true, ageSeconds: 24 * 3600, protect: false, password: '' };

interface SealOptionsProps {
  /** What is being sealed, shown first in the form. */
  children: ReactNode;
  /** Whether the thing itself is complete, such as every field of the payment details. */
  ready?: boolean;
  draft: Draft;
  lifetimes: typeof ANONYMOUS_LIFETIMES;
  onChange: (change: Partial<Draft>) => void;
  onSend: (options: SendOptions) => void;
  /** Missing for payment details, which need a link of their own. */
  toInbox?: { on: boolean; ready: boolean; fields: ReactNode; onToggle: (on: boolean) => void };
}

export function SealOptions({
  children,
  ready = true,
  draft,
  lifetimes,
  onChange,
  onSend,
  toInbox,
}: SealOptionsProps) {
  const { once, protect, password } = draft;
  const inbox = toInbox?.on === true;
  // Signing out can remove the lifetime that was chosen.
  const ageSeconds = lifetimes.some(({ seconds }) => seconds === draft.ageSeconds)
    ? draft.ageSeconds
    : DEFAULTS.ageSeconds;
  const id = useId();
  const [visited, setVisited] = useState(false);
  const weak = protect && !inbox ? passwordProblem(password, 'link') : null;
  const passwordInput = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (weak) {
      setVisited(true);
      passwordInput.current?.focus();
      return;
    }
    onSend({ password: protect ? password : null, once, ageSeconds });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {children}

      <fieldset hidden={inbox}>
        <legend className="text-base font-medium">Delete it after</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {lifetimes.map(({ seconds, label }) => (
            <label
              key={seconds}
              className="flex cursor-pointer items-center justify-center rounded-md border border-input/60 py-2.5 text-base has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
            >
              <input
                type="radio"
                name={`${id}-age`}
                className="sr-only"
                checked={ageSeconds === seconds}
                onChange={() => {
                  onChange({ ageSeconds: seconds });
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-4">
        <Setting
          id={`${id}-once`}
          title="Open once"
          detail={
            inbox
              ? 'Not for an inbox. The owner deletes it when they are done with it.'
              : 'After one person opens it, the link stops working.'
          }
          checked={once && !inbox}
          disabled={inbox}
          onChange={(on) => {
            onChange({ once: on });
          }}
        />
        <Setting
          id={`${id}-protect`}
          title="Add a password"
          detail={
            inbox
              ? 'Not needed. Only the owner of the inbox can open it.'
              : 'Tell them the password some other way, such as by phone.'
          }
          checked={protect && !inbox}
          disabled={inbox}
          onChange={(on) => {
            onChange({ protect: on });
            setVisited(false);
          }}
        />
        {protect && !inbox && (
          <NewPasswordField
            ref={passwordInput}
            label="Password"
            kind="link"
            value={password}
            error={visited ? weak : null}
            required
            help="We never see it and cannot recover it. After 20 wrong tries the link ends."
            onValue={(value) => {
              onChange({ password: value });
            }}
            onBlur={() => {
              if (password) setVisited(true);
            }}
          />
        )}
        {toInbox && (
          <Setting
            id={`${id}-inbox`}
            title="Send to an inbox link"
            detail="Goes straight into someone's Sealhand inbox. There is no link to pass on."
            checked={inbox}
            onChange={toInbox.onToggle}
          />
        )}
        {inbox && toInbox.fields}
      </div>

      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={!ready || Boolean(weak) || (inbox && !toInbox.ready)}
      >
        {inbox ? 'Seal and send' : 'Seal and get link'}
      </Button>
    </form>
  );
}

interface SettingProps {
  id: string;
  title: string;
  detail: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

function Setting({ id, title, detail, checked, disabled, onChange }: SettingProps) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <Label htmlFor={id} className="text-base">
          {title}
        </Label>
        <p id={`${id}-detail`} className="mt-1 text-sm text-muted-foreground">
          {detail}
        </p>
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        aria-describedby={`${id}-detail`}
        className="mt-0.5"
      />
    </div>
  );
}
