/**
 * How far someone got with confirming an address and signing up, so that they can go on after a
 * reload, in another tab or later that day. It never holds a password, a code or a key. What they may
 * do is decided by the session cookie alone.
 */
export interface Confirming {
  email: string;
  /** When the last code was sent. */
  sentAt: number;
  /** `created` means that the account exists, but its recovery key was not saved yet. */
  step: 'code' | 'confirmed' | 'created';
  first?: string;
  last?: string;
  country?: string;
}

const KEY = 'confirming';
const LONGEST = 100;
const KEEP_MS = 24 * 60 * 60_000;
export const CODE_LIFE_MS = 15 * 60_000;

/** Used when the browser blocks storage. It ends with the page. */
let copy: string | null = null;

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return copy;
  }
}

function store(text: string | null): void {
  copy = text;
  try {
    if (text === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, text);
  } catch {
    // Storage is blocked. The copy above is enough until the page is closed.
  }
}

const words = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length <= LONGEST ? value : undefined;

/** Storage can hold anything, for example from an older version of this page. */
function parse(text: string | null): Confirming | null {
  if (!text) return null;
  let found: Partial<Record<keyof Confirming, unknown>>;
  try {
    found = Object(JSON.parse(text)) as typeof found;
  } catch {
    return null;
  }
  const { email, sentAt, step } = found;
  if (typeof email !== 'string' || typeof sentAt !== 'number') return null;
  if (step !== 'code' && step !== 'confirmed' && step !== 'created') return null;
  const age = Date.now() - sentAt;
  if (age < 0 || age > KEEP_MS) return null;
  const [first, last, country] = [words(found.first), words(found.last), words(found.country)];
  return {
    email,
    sentAt,
    step,
    ...(first && { first }),
    ...(last && { last }),
    ...(country && { country }),
  };
}

export function readConfirming(): Confirming | null {
  const text = stored();
  const found = parse(text);
  if (text && !found) store(null);
  return found;
}

/** Changes what is given and keeps the rest, unless it is about another address. */
export function saveConfirming(change: Partial<Confirming> & { email: string }): Confirming {
  const before = readConfirming();
  const next: Confirming = {
    sentAt: Date.now(),
    step: 'code',
    ...(before?.email === change.email && before),
    ...change,
  };
  store(JSON.stringify(next));
  return next;
}

export function forgetConfirming(): void {
  store(null);
}

/** Tells about changes made in other tabs. */
export function onConfirming(changed: (now: Confirming | null) => void): () => void {
  const follow = ({ key }: StorageEvent): void => {
    if (key === KEY || key === null) changed(readConfirming());
  };
  window.addEventListener('storage', follow);
  return () => {
    window.removeEventListener('storage', follow);
  };
}

/** Whether this person never got to save the recovery key of their new account. */
export function missedKey(email: string | null): boolean {
  const found = readConfirming();
  return found?.step === 'created' && found.email === email;
}

export interface EmailLink {
  email: string;
  code: string;
}

/** Reads the part after # of the button in the email. */
export function parseEmailLink(hash: string): EmailLink | null {
  const values = new URLSearchParams(hash.slice(1));
  const [email, code] = [values.get('email'), values.get('code')];
  return email?.includes('@') && email.length <= 254 && code && /^\d{8}$/.test(code)
    ? { email: email.toLowerCase(), code }
    : null;
}
