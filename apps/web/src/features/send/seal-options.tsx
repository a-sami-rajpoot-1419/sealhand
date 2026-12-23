import { type ReactNode, type SubmitEvent, useId, useRef, useState } from 'react';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
const MIN_PASSWORD = 8;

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
  draft: Draft;
  lifetimes: typeof ANONYMOUS_LIFETIMES;
  onChange: (change: Partial<Draft>) => void;
  onSend: (options: SendOptions) => void;
}

export function SealOptions({ children, draft, lifetimes, onChange, onSend }: SealOptionsProps) {
  const { once, protect, password } = draft;
  // Signing out can remove the lifetime that was chosen.
  const ageSeconds = lifetimes.some(({ seconds }) => seconds === draft.ageSeconds)
    ? draft.ageSeconds
    : DEFAULTS.ageSeconds;
  const id = useId();
  const [tooShort, setTooShort] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (protect && password.length < MIN_PASSWORD) {
      setTooShort(true);
      passwordInput.current?.focus();
      return;
    }
    onSend({ password: protect ? password : null, once, ageSeconds });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {children}

      <fieldset>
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
          detail="After one person opens it, the link stops working."
          checked={once}
          onChange={(on) => {
            onChange({ once: on });
          }}
        />
        <Setting
          id={`${id}-protect`}
          title="Add a password"
          detail="Tell them the password some other way, such as by phone."
          checked={protect}
          onChange={(on) => {
            onChange({ protect: on });
            setTooShort(false);
          }}
        />
        {protect && (
          <TextField
            ref={passwordInput}
            label="Password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={password}
            error={tooShort ? `Use at least ${MIN_PASSWORD} characters.` : null}
            help="Three or four random words work well. We never see it and cannot recover it."
            onValue={(value) => {
              onChange({ password: value });
              setTooShort(false);
            }}
          />
        )}
      </div>

      <Button type="submit" size="lg" className="w-full">
        Seal and get link
      </Button>
    </form>
  );
}

interface SettingProps {
  id: string;
  title: string;
  detail: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}

function Setting({ id, title, detail, checked, onChange }: SettingProps) {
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
        onCheckedChange={onChange}
        aria-describedby={`${id}-detail`}
        className="mt-0.5"
      />
    </div>
  );
}
