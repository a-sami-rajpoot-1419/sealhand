/** What is wrong with something that was typed, in words, or null when it is fine. */
import { email as emailSchema } from '@sealhand/shared';

/** Reserved for examples (RFC 2606), so nobody can have an address there. */
const EXAMPLE = /@(.+\.)?example\.(com|net|org)$/i;

export function emailProblem(value: string): string | null {
  if (!value.trim()) return 'Enter your email address.';
  const parsed = emailSchema.safeParse(value);
  if (!parsed.success) return 'That is not a full email address. One looks like ana@gmail.com.';
  if (EXAMPLE.test(parsed.data)) return 'That is only an example. Enter your own address.';
  return null;
}

export const cleanEmail = (value: string): string => emailSchema.parse(value);

export const needed =
  (message: string) =>
  (value: string): string | null =>
    value.trim() ? null : message;

export const codeProblem = (value: string): string | null => {
  const digits = value.replace(/\s/g, '');
  if (!digits) return 'Enter the code from the email.';
  return /^\d{8}$/.test(digits) ? null : 'The code is 8 digits.';
};

export const secondFactorProblem = (value: string): string | null => {
  const clean = value.replace(/[\s-]/g, '');
  if (!clean) return 'Enter the code from your app.';
  return /^(\d{6}|[0-9a-z]{10})$/i.test(clean)
    ? null
    : 'The code in your app is 6 digits. A backup code has 10 letters and digits.';
};
