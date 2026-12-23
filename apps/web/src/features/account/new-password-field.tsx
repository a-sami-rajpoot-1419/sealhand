import type { RefObject } from 'react';
import { PasswordField } from '@/components/text-field';

interface NewPasswordFieldProps {
  ref: RefObject<HTMLInputElement | null>;
  label: string;
  value: string;
  error: string | null;
  onValue: (value: string) => void;
}

export function NewPasswordField(props: NewPasswordFieldProps) {
  return (
    <PasswordField
      {...props}
      autoComplete="new-password"
      help="At least 12 characters. Four random words work well."
    />
  );
}
