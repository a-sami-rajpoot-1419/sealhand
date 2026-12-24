import { Check, Circle, Dices } from 'lucide-react';
import { type RefObject, useId, useState } from 'react';
import { PasswordInput } from '@/components/text-field';
import { Button } from '@/components/ui/button';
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
  onValue: (value: string) => void;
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
}: NewPasswordFieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const suggest = async (): Promise<void> => {
    try {
      const { suggestPassword } = await import('@sealhand/crypto');
      onValue(suggestPassword());
      // Nobody can write down or save what they cannot see.
      setShown(true);
      setNote('Filled in for you. Save it before you go on, because nobody can look it up later.');
      ref.current?.focus();
    } catch (failure) {
      setNote(explain(failure));
    }
  };

  return (
    <div>
      <PasswordInput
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
      <Button variant="outline" size="sm" className="mt-3" onClick={() => void suggest()}>
        <Dices aria-hidden />
        Suggest a strong password
      </Button>
      <p role="status" className="mt-2 text-sm text-muted-foreground empty:hidden">
        {note}
      </p>
    </div>
  );
}
