import { type ComponentProps, useId } from 'react';
import { Label } from '@/components/ui/label';
import { RequiredMark } from './text-field';

interface TextAreaProps extends Omit<ComponentProps<'textarea'>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onValue: (value: string) => void;
  help?: string | undefined;
  error?: string | null;
}

export function TextArea({
  label,
  value,
  onValue,
  help,
  error,
  required,
  ...props
}: TextAreaProps) {
  const id = useId();
  const note = error ?? help;
  return (
    <div>
      <Label htmlFor={id}>
        {label}
        {required && <RequiredMark />}
      </Label>
      <textarea
        rows={3}
        {...props}
        id={id}
        value={value}
        aria-required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={note ? `${id}-note` : undefined}
        className="mt-2 block w-full rounded-md border border-input bg-background px-3 py-2 text-base placeholder:text-muted-foreground aria-invalid:border-destructive"
        onChange={(event) => {
          onValue(event.target.value);
        }}
      />
      {note && (
        <p
          id={`${id}-note`}
          className={`mt-1.5 text-sm ${error ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}
