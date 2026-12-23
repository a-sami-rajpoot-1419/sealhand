/** Signed payment details. Sealhand moves no money and cannot tell who owns an account. */
import { keccak_256 } from '@noble/hashes/sha3.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base16, bech32, bech32m, createBase58check } from '@scure/base';
import { z } from './zod-config.ts';
import { type Bytes, fromBase64Url, fromUtf8, toBase64Url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { sign, type SigningKey, verify } from './sign.ts';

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

const compact = z.string().transform((value) => value.replace(/[\s-]/g, ''));
const upper = compact.transform((value) => value.toUpperCase());

/** Spaces and dashes are removed first. The messages are shown next to the field. */
export const paymentAccount = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('iban'),
    iban: upper.refine(validIban, 'That IBAN has a typo or is incomplete.'),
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
]);
export type PaymentAccount = z.infer<typeof paymentAccount>;

/** Invisible characters could make two different texts look the same. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .refine((v) => !/[\p{Cc}\p{Cf}]/u.test(v), 'Remove the hidden characters. Type it by hand.');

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
