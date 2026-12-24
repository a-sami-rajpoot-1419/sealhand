/**
 * The one rule set for every new password. Length counts most, so there is no demand for capitals or
 * symbols: such rules lead to predictable passwords (NIST SP 800-63B-4). Passwords that already
 * exist are never checked against these rules.
 */
export type PasswordKind = 'account' | 'link';

/** A link is also protected by its own secret and stops after 20 wrong tries. */
const MIN_LENGTH: Record<PasswordKind, number> = { account: 15, link: 8 };
export const MAX_PASSWORD = 128;

/** The ones people choose most, without the numbers and symbols they add at the end. */
const COMMON = new Set(
  `password passw0rd passwort motdepasse contrasena senha parola letmein letmeinnow welcome welcomeback
  iloveyou iloveyousomuch football baseball basketball princess sunshine superman batman spiderman
  starwars pokemon michael jennifer jessica charlie jordan liverpool chelsea arsenal barcelona
  computer internet samsung google facebook whatsapp instagram microsoft windows administrator
  admin administrador changeme changemenow default secret topsecret trustno mustang corvette ferrari
  mercedes dragon monkey shadow master killer hunter ranger whatever nothing freedom forever
  flower butterfly chocolate cheese banana orange summer winter spring autumn monday friday
  december november september october january february qwerty qwertyuiop asdfghjkl zxcvbnm qazwsx
  qazwsxedc qwerasdf asdf abcd abcdef test testtest testing temporary guest login hello helloworld
  pakistan pakistanzindabad karachi lahore india mumbai london america thisisapassword
  mypassword mypasswordispassword passwordpassword correcthorsebatterystaple sealhand`.split(/\s+/),
);

const RUNS = [
  'abcdefghijklmnopqrstuvwxyz',
  '01234567890123456789',
  'qwertyuiopasdfghjklzxcvbnm',
  'qwertyuiop[]asdfghjkl;zxcvbnm,./',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik,9ol.0p;/',
];

const LOOKALIKES: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

/** One piece over and over, such as "abcabcabc". */
const isRepeated = (text: string): boolean => /^(.{1,8}?)\1+$/su.test(text);

const isRun = (text: string): boolean =>
  text.length >= 4 &&
  RUNS.some((run) => run.includes(text) || Array.from(run).reverse().join('').includes(text));

/** Also sees through added numbers, symbols, spaces and "p4ssw0rd" spellings. */
function isCommon(password: string): boolean {
  const lower = password.toLowerCase();
  const joined = lower.replace(/[\s_.-]+/g, '');
  const core = joined.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  const plain = joined
    .replace(/[^\p{L}]*\d{2,}[^\p{L}]*$/u, '')
    .replace(/[013457@$!]/g, (sign) => LOOKALIKES[sign] ?? sign);
  return (
    // Only numbers: a date, a phone number or a card.
    /^\d*$/.test(joined) ||
    isRepeated(joined) ||
    [joined, core, plain].some((text) => COMMON.has(text) || isRun(text))
  );
}

function containsEmail(password: string, email: string): boolean {
  const [name = ''] = email.toLowerCase().split('@');
  return name.length >= 4 && password.toLowerCase().includes(name);
}

export interface PasswordCheck {
  /** Shown next to the tick. */
  rule: string;
  met: boolean;
  /** What to do about it, shown when someone tries to continue anyway. */
  advice: string;
}

/** Every rule with whether this password meets it. An empty password meets none. */
export function checkPassword(
  password: string,
  kind: PasswordKind,
  email: string | null = null,
): PasswordCheck[] {
  // Counts whole characters, so one emoji is not worth two.
  const { length } = Array.from(password);
  const min = MIN_LENGTH[kind];
  const typed = length > 0;
  return [
    {
      rule: `${min} to ${MAX_PASSWORD} characters`,
      met: length >= min && length <= MAX_PASSWORD,
      advice:
        length > MAX_PASSWORD
          ? `Use at most ${MAX_PASSWORD} characters.`
          : `Use at least ${min} characters.`,
    },
    {
      rule: 'Not a common or repeated password',
      met: typed && !isCommon(password),
      advice: 'That is one of the first passwords people try. Choose another.',
    },
    ...(email === null
      ? []
      : [
          {
            rule: 'Does not contain your email name',
            met: typed && !containsEmail(password, email),
            advice: 'Leave your email address out of it.',
          },
        ]),
  ];
}

export function passwordProblem(
  password: string,
  kind: PasswordKind,
  email: string | null = null,
): string | null {
  return checkPassword(password, kind, email).find(({ met }) => !met)?.advice ?? null;
}
