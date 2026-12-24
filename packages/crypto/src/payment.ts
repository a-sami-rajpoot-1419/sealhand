/** Signed payment details. Sealhand moves no money and cannot tell who owns an account. */
import { keccak_256 } from '@noble/hashes/sha3.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base16, bech32, bech32m, createBase58check } from '@scure/base';
import { z } from './zod-config.ts';
import { type Bytes, fromBase64Url, fromUtf8, toBase64Url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { sign, type SigningKey, verify } from './sign.ts';

/** How long an IBAN is in each country of the SWIFT registry. */
const IBAN_LENGTHS = new Map(
  `AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BI27 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DJ27 DK18
  DO28 EE20 EG29 ES24 FI18 FK18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HN28 HR21 HU28 IE22 IL23
  IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 LY25 MC27 MD24 ME22 MK19 MN20 MR27
  MT31 MU30 NI28 NL18 NO15 OM23 PK24 PL28 PS29 PT25 QA29 RO24 RS22 RU33 SA24 SC31 SD18 SE24 SI19
  SK24 SM27 SO23 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20 YE30`
    .split(/\s+/)
    .map((entry) => [entry.slice(0, 2), Number(entry.slice(2))]),
);

/** What is wrong with an IBAN without spaces, in words, or null. */
function ibanProblem(iban: string): string | null {
  if (!iban) return 'Enter the IBAN.';
  if (!/^[A-Z]{2}/.test(iban)) return 'An IBAN starts with two letters for the country.';
  if (!/^[A-Z0-9]+$/.test(iban)) return 'An IBAN has only letters and digits.';
  // A country may join after this list was written, so an unknown one is only checked for typos.
  const length = IBAN_LENGTHS.get(iban.slice(0, 2));
  if (length !== undefined && iban.length !== length) {
    return `An IBAN that starts with ${iban.slice(0, 2)} has ${length} characters. This one has ${iban.length}.`;
  }
  return validIban(iban) ? null : 'That IBAN has a typo or is incomplete.';
}

/** ISO 7064: letters become numbers, and the whole must leave 1 when divided by 97. */
function validIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (letter) =>
    String(letter.charCodeAt(0) - 55),
  );
  return BigInt(digits) % 97n === 1n;
}

function validRouting(routing: string): boolean {
  if (!/^\d{9}$/.test(routing) || routing === '000000000') return false;
  const weights = [3, 7, 1];
  const parts = Array.from(routing, (digit, i) => Number(digit) * (weights[i % 3] ?? 0));
  return parts.reduce((total, part) => total + part, 0) % 10 === 0;
}

const base58 = createBase58check(sha256);

function validBitcoin(address: string): boolean {
  try {
    if (!/^bc1/i.test(address)) {
      const bytes = base58.decode(address);
      return bytes.length === 21 && (bytes[0] === 0 || bytes[0] === 5);
    }
    const text = address as `${string}1${string}`;
    const version = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(address.charAt(3).toLowerCase());
    const coder = version === 0 ? bech32 : bech32m;
    const { prefix, words } = coder.decode(text);
    const { length } = coder.fromWords(words.slice(1));
    if (prefix !== 'bc' || version > 16) return false;
    return version === 0 ? length === 20 || length === 32 : length >= 2 && length <= 40;
  } catch {
    // The decoders throw on any wrong character or checksum.
    return false;
  }
}

/** The capital letters are the checksum, so an address without them cannot be checked for typos. */
function validEthereum(address: string): boolean {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
  const lower = address.slice(2).toLowerCase();
  const hash = base16.encode(keccak_256(utf8(lower)));
  const expected = Array.from(lower, (character, i) =>
    parseInt(hash[i] ?? '0', 16) > 7 ? character.toUpperCase() : character,
  );
  return expected.join('') === address.slice(2);
}

/** Invisible characters could make two different texts look the same. */
const hidden = /[\p{Cc}\p{Cf}]/u;
const HIDDEN = 'Remove the hidden characters. Type it by hand.';

const compact = z.string().transform((value) => value.replace(/[\s-]/g, ''));
const upper = compact.transform((value) => value.toUpperCase());

/** The longest description of an account that fits none of the other kinds. */
export const OTHER_MAX = 600;

/** Spaces and dashes are removed first. The messages are shown next to the field. */
export const paymentAccount = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('iban'),
    iban: upper.superRefine((iban, context) => {
      const message = ibanProblem(iban);
      if (message) context.addIssue({ code: 'custom', message });
    }),
  }),
  z.object({
    kind: z.literal('us'),
    routing: compact.refine(validRouting, 'That routing number has a typo. It has 9 digits.'),
    account: compact.refine((v) => /^\d{4,17}$/.test(v), 'Enter 4 to 17 digits.'),
  }),
  z.object({
    kind: z.literal('uk'),
    sortCode: compact.refine((v) => /^\d{6}$/.test(v), 'A sort code has 6 digits.'),
    account: compact.refine((v) => /^\d{8}$/.test(v), 'A UK account number has 8 digits.'),
  }),
  z.object({
    kind: z.literal('bitcoin'),
    address: z.string().trim().refine(validBitcoin, 'That is not a valid Bitcoin address.'),
  }),
  z.object({
    kind: z.literal('ethereum'),
    address: z
      .string()
      .trim()
      .refine(
        validEthereum,
        'That address has a typo. Copy it with its capital letters, which are used to check it.',
      ),
  }),
  /** Anything else, in the sender's own words. Nothing about it can be checked. */
  z.object({
    kind: z.literal('other'),
    text: z
      .string()
      .transform((value) => value.replaceAll('\r\n', '\n').trim())
      .refine((v) => v.length > 0, 'Write where the money should go.')
      .refine((v) => v.length <= OTHER_MAX, `Use at most ${OTHER_MAX} characters.`)
      .refine((v) => !hidden.test(v.replaceAll('\n', '')), HIDDEN),
  }),
]);
export type PaymentAccount = z.infer<typeof paymentAccount>;

const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .refine((v) => !hidden.test(v), HIDDEN);

export const paymentDetails = z.object({
  payee: line(100).refine((v) => v.length > 0, 'Enter the name on the account.'),
  account: paymentAccount,
  amount: line(40),
  reference: line(140),
});
export type PaymentDetails = z.infer<typeof paymentDetails>;

/** Kept inside the encrypted file, so the server cannot tell payment details from other files. */
export const PAYMENT_TYPE = 'application/vnd.sealhand.payment+json';

const statement = z.object({
  v: z.literal(1),
  /** The link these details were signed for. Copying them into another link is caught. */
  share: z.string(),
  signedAt: z.iso.datetime(),
  details: paymentDetails,
});

const document = z.object({ payload: z.string(), signature: z.string(), publicKey: z.string() });

export interface SignedPayment {
  readonly details: PaymentDetails;
  readonly signedAt: string;
  readonly publicKey: Bytes;
  /** The exact signed bytes, for the confirmation words. */
  readonly payload: Bytes;
}

export function signPayment(
  key: SigningKey,
  share: string,
  details: PaymentDetails,
): { file: Bytes; payload: Bytes } {
  const content = { v: 1, share, signedAt: new Date().toISOString(), details };
  const payload = utf8(JSON.stringify(statement.parse(content)));
  const signed: z.infer<typeof document> = {
    payload: toBase64Url(payload),
    signature: toBase64Url(sign(key, 'payment', payload)),
    publicKey: toBase64Url(key.publicKey),
  };
  return { file: utf8(JSON.stringify(signed)), payload };
}

/**
 * Proves that the holder of `publicKey` signed these details for this link. It does not prove who
 * that is: only the confirmation words or an earlier confirmation do.
 */
export function openPayment(file: Bytes, share: string): SignedPayment {
  let content: z.infer<typeof statement>;
  let payload: Bytes;
  let publicKey: Bytes;
  try {
    const signed = document.parse(JSON.parse(fromUtf8(file)));
    payload = fromBase64Url(signed.payload);
    publicKey = fromBase64Url(signed.publicKey);
    verify(publicKey, 'payment', payload, fromBase64Url(signed.signature));
    content = statement.parse(JSON.parse(fromUtf8(payload)));
  } catch (cause) {
    if (cause instanceof CryptoError) throw cause;
    throw new CryptoError('corrupt', 'Payment details are not readable', { cause });
  }
  if (content.share !== share) {
    throw new CryptoError('bad_signature', 'Payment details were signed for another link');
  }
  return { details: content.details, signedAt: content.signedAt, publicKey, payload };
}

const knownPayee = z.object({
  v: z.literal(1),
  publicKey: z.string(),
  payee: z.string(),
  account: paymentAccount,
  confirmedAt: z.iso.datetime(),
});
/** Details this person confirmed earlier. Stored sealed in their account. */
export type KnownPayee = z.infer<typeof knownPayee>;

export function toKnownPayee({ publicKey, details }: SignedPayment): KnownPayee {
  const { payee, account } = details;
  const confirmedAt = new Date().toISOString();
  return { v: 1, publicKey: toBase64Url(publicKey), payee, account, confirmedAt };
}

export const encodeKnownPayee = (known: KnownPayee): Bytes => utf8(JSON.stringify(known));

export function decodeKnownPayee(bytes: Bytes): KnownPayee {
  try {
    return knownPayee.parse(JSON.parse(fromUtf8(bytes)));
  } catch (cause) {
    throw new CryptoError('corrupt', 'Saved payee is not readable', { cause });
  }
}

export type PayeeCheck =
  /** Same key and same account as confirmed before. */
  | { result: 'same'; before: KnownPayee }
  /** Same key, but the money would now go somewhere else. */
  | { result: 'account_changed'; before: KnownPayee }
  /** Same name or same account, signed by someone with a different key. */
  | { result: 'key_changed'; before: KnownPayee }
  | { result: 'new' };

const nameKey = (name: string): string =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const accountKey = ({ kind, ...fields }: PaymentAccount): string =>
  JSON.stringify([kind, ...Object.entries(fields).sort()]);

/** Compares with every confirmation, newest first, and reports the most alarming difference. */
export function checkPayee(
  { publicKey, details }: SignedPayment,
  known: readonly KnownPayee[],
): PayeeCheck {
  const key = toBase64Url(publicKey);
  const account = accountKey(details.account);
  const newest = [...known].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  const byKey = newest.filter((item) => item.publicKey === key);
  const [latest] = byKey;
  if (latest) {
    const same = accountKey(latest.account) === account;
    return { result: same ? 'same' : 'account_changed', before: latest };
  }
  const lookalike = newest.find(
    (item) =>
      nameKey(item.payee) === nameKey(details.payee) || accountKey(item.account) === account,
  );
  return lookalike ? { result: 'key_changed', before: lookalike } : { result: 'new' };
}
