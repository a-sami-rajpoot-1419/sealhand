import { type ComponentProps, useId } from 'react';
import { Label } from '@/components/ui/label';
import { RequiredMark } from './text-field';

interface SelectFieldProps extends Omit<ComponentProps<'select'>, 'onChange' | 'value'> {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  /** Shown first, for choosing nothing. */
  empty?: string;
  onValue: (value: string) => void;
}

export function SelectField({
  label,
  value,
  options,
  empty,
  required,
  onValue,
  ...props
}: SelectFieldProps) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>
        {label}
        {required && <RequiredMark />}
      </Label>
      <select
        {...props}
        id={id}
        value={value}
        className="mt-2 h-11 w-full rounded-md border border-input bg-card px-3 text-base"
        onChange={(event) => {
          onValue(event.target.value);
        }}
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
