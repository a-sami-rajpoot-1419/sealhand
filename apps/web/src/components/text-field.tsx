import { Eye, EyeOff } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId, useState } from 'react';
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
}

export function TextField({
  label,
  value,
  onValue,
  help,
  error,
  action,
  describedBy,
  className,
  ...props
}: TextFieldProps) {
  const id = useId();
  const note = error ?? help;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative mt-2">
        <Input
          {...props}
          id={id}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={cn(note && `${id}-note`, describedBy) || undefined}
          className={cn(action && 'pr-12', className)}
          onChange={(event) => {
            onValue(event.target.value);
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

/** Hidden until someone presses the eye. */
export function PasswordInput({ shown, onShown, ...props }: PasswordInputProps) {
  return (
    <TextField
      autoCapitalize="none"
      spellCheck={false}
      {...props}
      type={shown ? 'text' : 'password'}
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
