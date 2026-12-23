export const MIN_ACCOUNT_PASSWORD = 12;

/** Length matters most. This also refuses the easiest guesses. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < MIN_ACCOUNT_PASSWORD) {
    return `Use at least ${MIN_ACCOUNT_PASSWORD} characters.`;
  }
  const lower = password.toLowerCase();
  const [name = ''] = email.toLowerCase().split('@');
  if (name.length >= 4 && lower.includes(name)) return 'Leave your email address out of it.';
  if (new Set(lower).size < 5) return 'That repeats the same few characters. Mix it up.';
  return null;
}
