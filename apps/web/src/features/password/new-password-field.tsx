import { Check, Circle, Copy, Dices } from 'lucide-react';
import { type RefObject, useId, useState } from 'react';
import { PasswordInput } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { COPY_BLOCKED, useCopy } from '@/hooks/use-copy';
import { cn } from '@/lib/cn';
import { explain } from '@/lib/explain';
import { checkPassword, type PasswordKind } from './password-rules';

interface NewPasswordFieldProps {
  ref: RefObject<HTMLInputElement | null>;
  label: string;
  kind: PasswordKind;
  /** Only for accounts, whose password must not contain it. */
  email?: string;
  value: string;
  error: string | null;
  help?: string;
  required?: boolean;
  onValue: (value: string) => void;
  onBlur?: () => void;
  onAutofill?: () => void;
}

/** For choosing a password. Shows which rules it meets while someone types, and can suggest one. */
export function NewPasswordField({
  ref,
  label,
  kind,
  email,
  value,
  error,
  help,
  onValue,
  ...props
}: NewPasswordFieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [suggested, setSuggested] = useState(false);
  const { status, copy } = useCopy(value);

  const suggest = async (): Promise<void> => {
    try {
      const { suggestPassword } = await import('@sealhand/crypto');
      onValue(suggestPassword());
      // Others may be looking at the screen, so it stays hidden and can be copied unseen.
      setShown(false);
      setSuggested(true);
      setNote(
        'A strong password is filled in. Copy it to your password manager now, or press the eye to see it. Nobody can look it up later.',
      );
      ref.current?.focus();
    } catch (failure) {
      setNote(explain(failure));
    }
  };

  return (
    <div>
      <PasswordInput
        {...props}
        placeholder={kind === 'account' ? 'At least 15 characters' : 'At least 8 characters'}
        ref={ref}
        label={label}
        // Browsers and password managers offer to make and keep a password when they see this.
        autoComplete="new-password"
        value={value}
        error={error}
        help={help}
        describedBy={`${id}-rules`}
        shown={shown}
        onShown={setShown}
        onValue={(next) => {
          onValue(next);
          setNote(null);
          setSuggested(false);
        }}
      />
      <ul id={`${id}-rules`} className="mt-3 space-y-1.5 text-sm">
        {checkPassword(value, kind, email ?? null).map(({ rule, met }) => (
          <li
            key={rule}
            className={cn(
              'flex items-center gap-2',
              met ? 'text-success' : 'text-muted-foreground',
            )}
          >
            {met ? (
              <Check aria-hidden className="size-4 shrink-0" strokeWidth={3} />
            ) : (
              <Circle aria-hidden className="size-4 shrink-0 scale-50" />
            )}
            <span>
              {rule}
              <span className="sr-only">{met ? ', done' : ', not yet'}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => void suggest()}>
          <Dices aria-hidden />
          Suggest a strong password
        </Button>
        {suggested && (
          <Button variant="secondary" size="sm" onClick={copy}>
            {status === 'copied' ? <Check /> : <Copy />}
            {status === 'copied' ? 'Copied' : 'Copy password'}
          </Button>
        )}
      </div>
      <p role="status" className="mt-2 text-sm text-muted-foreground empty:hidden">
        {status === 'blocked' ? COPY_BLOCKED : note}
      </p>
    </div>
  );
}
