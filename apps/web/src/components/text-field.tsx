import { Eye, EyeOff } from 'lucide-react';
import { type ComponentProps, type ReactNode, type SyntheticEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/cn';

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onValue: (value: string) => void;
  help?: ReactNode;
  error?: string | null;
  /** Sits inside the right edge of the input. */
  action?: ReactNode;
  /** The id of something else that explains the field. */
  describedBy?: string;
  /** The browser filled this in by itself, which it does not always tell a page. */
  onAutofill?: (() => void) | undefined;
}

/** Read out as "required" by the field itself. */
export const RequiredMark = () => (
  <span aria-hidden className="text-destructive after:ml-0.5 after:content-['*']" />
);

export function TextField({
  label,
  value,
  onValue,
  help,
  error,
  action,
  describedBy,
  onAutofill,
  required,
  className,
  ...props
}: TextFieldProps) {
  const id = useId();
  const note = error ?? help;
  return (
    <div>
      <Label htmlFor={id}>
        {label}
        {required && <RequiredMark />}
      </Label>
      <div className="relative mt-2">
        <Input
          {...props}
          id={id}
          value={value}
          aria-required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={cn(note && `${id}-note`, describedBy) || undefined}
          className={cn(action && 'pr-12', className)}
          onChange={(event) => {
            onValue(event.target.value);
          }}
          onAnimationStart={({ animationName }) => {
            if (animationName === 'autofilled') onAutofill?.();
          }}
        />
        {action && <div className="absolute inset-y-0 right-0">{action}</div>}
      </div>
      {note && (
        <p
          id={`${id}-note`}
          className={cn('mt-1.5 text-sm', error ? 'text-destructive' : 'text-muted-foreground')}
        >
          {note}
        </p>
      )}
    </div>
  );
}

type PasswordFieldProps = Omit<TextFieldProps, 'type' | 'action'>;

interface PasswordInputProps extends PasswordFieldProps {
  shown: boolean;
  onShown: (shown: boolean) => void;
}

/** Hidden until someone presses the eye. What is hidden cannot be copied or dragged out either. */
export function PasswordInput({ shown, onShown, ...props }: PasswordInputProps) {
  const refuseHidden = (event: SyntheticEvent): void => {
    if (!shown) event.preventDefault();
  };
  return (
    <TextField
      autoCapitalize="none"
      spellCheck={false}
      {...props}
      type={shown ? 'text' : 'password'}
      onCopy={refuseHidden}
      onCut={refuseHidden}
      onDragStart={refuseHidden}
      action={
        <Button
          variant="ghost"
          size="icon"
          // A background here would cover the border of the field.
          className="text-muted-foreground hover:bg-transparent hover:text-foreground"
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => {
            onShown(!shown);
          }}
        >
          {shown ? <EyeOff /> : <Eye />}
        </Button>
      }
    />
  );
}

/** For a password that already exists. Use NewPasswordField to choose one. */
export function PasswordField(props: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return <PasswordInput {...props} shown={shown} onShown={setShown} />;
}
