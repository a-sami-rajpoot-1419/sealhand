import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Bytes,
  checkInboxKey,
  checkPayee,
  checkReceipt,
  confirmationWords,
  createInboxItem,
  createLink,
  decodeKnownPayee,
  encodeKnownPayee,
  type ExpectedReceipt,
  extendLog,
  formatProof,
  fromUtf8,
  generateKeyPair,
  generateSigningKey,
  inboxFingerprint,
  LOG_START,
  logEntry,
  type LoggedReceipt,
  openInboxItem,
  openPayment,
  parseProof,
  paymentAccount,
  type PaymentDetails,
  paymentDetails,
  randomBytes,
  receiptKey,
  sign,
  signPayment,
  signReceipt,
  toBase64Url,
  toKnownPayee,
  utf8,
} from '../src/index.ts';

const flip = (bytes: Bytes, at: number): Bytes => {
  const copy = bytes.slice();
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
};
const code = (value: string): unknown => expect.objectContaining({ code: value });

describe('inbox', () => {
  const note = { from: 'Ana', message: 'The signed lease.\nThanks!' };

  it('opens for its owner only, with the note', async () => {
    const [owner, stranger] = await Promise.all([generateKeyPair(), generateKeyPair()]);
    const item = await createInboxItem(owner.recipient, note);
    const opened = await openInboxItem(item.shareId, item.sealedIdentity, owner.identity);
    expect(opened).toEqual({ keys: item.keys, note });
    await expect(
      openInboxItem(item.shareId, item.sealedIdentity, stranger.identity),
    ).rejects.toEqual(code('wrong_key'));
  });

  it('refuses an item moved to another id, or altered', async () => {
    const owner = await generateKeyPair();
    const [a, b] = await Promise.all([
      createInboxItem(owner.recipient, note),
      createInboxItem(owner.recipient, note),
    ]);
    await expect(openInboxItem(a.shareId, b.sealedIdentity, owner.identity)).rejects.toEqual(
      code('corrupt'),
    );
    const altered = flip(a.sealedIdentity, a.sealedIdentity.length - 1);
    await expect(openInboxItem(a.shareId, altered, owner.identity)).rejects.toEqual(
      code('wrong_key'),
    );
  });

  it('catches a server that hands out its own key', async () => {
    const [owner, server] = await Promise.all([generateKeyPair(), generateKeyPair()]);
    const fragment = `#${toBase64Url(await inboxFingerprint(owner.recipient))}`;
    await expect(checkInboxKey(owner.recipient, fragment)).resolves.toHaveLength(32);
    await expect(checkInboxKey(server.recipient, fragment)).rejects.toEqual(code('wrong_key'));
    await expect(checkInboxKey(owner.recipient, '')).rejects.toEqual(code('wrong_key'));
  });

  it('refuses a note that is too long, and a classical key', async () => {
    const { recipient } = await generateKeyPair();
    await expect(
      createInboxItem(recipient, { from: '', message: 'x'.repeat(501) }),
    ).rejects.toEqual(code('invalid_input'));
    await expect(createInboxItem('age1qqqq', note)).rejects.toEqual(code('invalid_input'));
  });
});

describe('receipts', () => {
  const digest = toBase64Url(randomBytes(32));
  const grant = toBase64Url(randomBytes(32));
  const recordedAt = new Date('2026-12-23T10:00:00.123Z');
  let identity: string;
  let expected: ExpectedReceipt;
  let receipt: LoggedReceipt;

  beforeAll(async () => {
    const link = await createLink();
    identity = link.keys.identity;
    const { publicKey } = await receiptKey(identity);
    expected = { share: link.shareId, digest, publicKey };
    const signed = await signReceipt(identity, link.shareId, digest, grant);
    const before = await extendLog(LOG_START, [randomBytes(32), randomBytes(32)]);
    const later = [randomBytes(32), randomBytes(32)];
    const entry = await logEntry(signed, recordedAt);
    const head = await extendLog(before, [entry, ...later]);
    receipt = { ...signed, recordedAt, seq: 3, before, later, checkpoint: { seq: 5, head } };
  });

  it('computes the documented log values', async () => {
    const h = (...parts: Uint8Array[]) =>
      parts.reduce((hash, part) => hash.update(part), createHash('sha256')).digest();
    const size = (n: number) => Buffer.from([0, 0, 0, n]);
    const time = Buffer.alloc(8);
    time.writeBigUInt64BE(BigInt(recordedAt.getTime()));
    const small = { payload: utf8('payload'), signature: utf8('signature') };
    const entry = await logEntry(small, recordedAt);
    expect(Buffer.from(entry)).toEqual(
      h(size(7), small.payload, size(9), small.signature, size(8), time),
    );
    expect(Buffer.from(await extendLog(LOG_START, [entry]))).toEqual(h(LOG_START, entry));
  });

  it('checks out, also after being saved to a file', async () => {
    const { statement, logged } = await checkReceipt(receipt, expected);
    expect(logged).toBe(true);
    const opening = createHash('sha256').update(grant).digest('base64url');
    expect(statement).toMatchObject({ share: expected.share, digest, opening });
    const saved = parseProof(formatProof(receipt, expected));
    expect(saved).toEqual({ receipt, expected });
    await expect(checkReceipt({ ...receipt, checkpoint: null }, expected)).resolves.toMatchObject({
      logged: false,
    });
  });

  it('is refused when forged, replayed, swapped or altered', async () => {
    const forger = await receiptKey((await generateKeyPair()).identity);
    const forged = { ...receipt, signature: sign(forger, 'receipt', receipt.payload) };
    await expect(checkReceipt(forged, expected)).rejects.toEqual(code('bad_signature'));

    const wrongPurpose = {
      ...receipt,
      signature: sign(await receiptKey(identity), 'payment', receipt.payload),
    };
    await expect(checkReceipt(wrongPurpose, expected)).rejects.toEqual(code('bad_signature'));

    const altered = { ...receipt, payload: flip(receipt.payload, 60) };
    await expect(checkReceipt(altered, expected)).rejects.toEqual(code('bad_signature'));

    for (const other of [{ share: 'another' }, { digest: 'another' }]) {
      await expect(checkReceipt(receipt, { ...expected, ...other })).rejects.toEqual(
        code('corrupt'),
      );
    }
  });

  it('is refused when any part of the log was rewritten', async () => {
    const checkpoint = receipt.checkpoint;
    if (!checkpoint) throw new Error('unreachable');
    const rewritten: Partial<LoggedReceipt>[] = [
      { recordedAt: new Date(recordedAt.getTime() + 1) },
      { before: flip(receipt.before, 0) },
      { later: receipt.later.slice(1) },
      { later: [...receipt.later].reverse() },
      { seq: 2 },
      { checkpoint: { ...checkpoint, head: flip(checkpoint.head, 31) } },
    ];
    for (const change of rewritten) {
      await expect(checkReceipt({ ...receipt, ...change }, expected)).rejects.toEqual(
        code('corrupt'),
      );
    }
  });

  it('refuses files that are not receipts', () => {
    for (const file of ['', '{}', '[1]', formatProof(receipt, expected).slice(0, 200)]) {
      expect(() => parseProof(file)).toThrow(code('invalid_input'));
    }
  });
});

describe('payment accounts', () => {
  it.each([
    { kind: 'iban', iban: 'gb82 west 1234 5698 7654 32' },
    { kind: 'iban', iban: 'DE89370400440532013000' },
    { kind: 'iban', iban: 'PK36 SCBL 0000 0011 2345 6702' },
    { kind: 'us', routing: '021000021', account: '1234 5678' },
    { kind: 'uk', sortCode: '20-00-00', account: '55779911' },
    // Published examples: the genesis block, Bitcoin wiki, BIP-173, BIP-350 and EIP-55.
    { kind: 'bitcoin', address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa' },
    { kind: 'bitcoin', address: '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy' },
    { kind: 'bitcoin', address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' },
    {
      kind: 'bitcoin',
      address: 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0',
    },
    { kind: 'ethereum', address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' },
    { kind: 'ethereum', address: '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359' },
    { kind: 'other', text: 'Easypaisa 0300 1234567\r\nAna Khan' },
  ])('accepts $kind $iban$routing$sortCode$address', (account) => {
    expect(paymentAccount.safeParse(account).error).toBeUndefined();
  });

  it.each([
    { kind: 'iban', iban: 'GB82WEST12345698765433' },
    { kind: 'iban', iban: 'GB28WEST12345698765432' },
    { kind: 'iban', iban: '' },
    { kind: 'us', routing: '021000012', account: '12345678' },
    { kind: 'us', routing: '000000000', account: '12345678' },
    { kind: 'us', routing: '021000021', account: '123' },
    { kind: 'uk', sortCode: '20000', account: '55779911' },
    { kind: 'uk', sortCode: '200000', account: '5577991' },
    { kind: 'bitcoin', address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb' },
    { kind: 'bitcoin', address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5' },
    { kind: 'bitcoin', address: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx' },
    // Version 0 with the newer checksum, from the BIP-350 list of invalid addresses.
    { kind: 'bitcoin', address: 'bc1q0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq2ntxxu' },
    { kind: 'bitcoin', address: '' },
    { kind: 'ethereum', address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1Beaed' },
    { kind: 'ethereum', address: '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed' },
    { kind: 'other', address: 'x' },
    { kind: 'other', text: ' \n ' },
    { kind: 'other', text: 'Pay\u202e here' },
    { kind: 'other', text: 'x'.repeat(601) },
  ])('refuses $kind $iban$routing$sortCode$address', (account) => {
    expect(paymentAccount.safeParse(account).success).toBe(false);
  });

  it('says how long an IBAN of its country is', () => {
    const result = paymentAccount.safeParse({ kind: 'iban', iban: 'PK36SCBL000000112345670' });
    expect(result.error?.issues.map(({ message }) => message)).toEqual([
      'An IBAN that starts with PK has 24 characters. This one has 23.',
    ]);
  });

  it('catches every single wrong digit in an IBAN', () => {
    const iban = 'DE89370400440532013000';
    for (let at = 2; at < iban.length; at++) {
      const wrong = iban.slice(0, at) + String((Number(iban[at]) + 1) % 10) + iban.slice(at + 1);
      expect(paymentAccount.safeParse({ kind: 'iban', iban: wrong }).success, wrong).toBe(false);
    }
  });

  it('refuses hidden characters that make two names look alike', () => {
    const base = { account: { kind: 'iban', iban: 'DE89370400440532013000' }, amount: '' };
    for (const payee of ['Acme\u200b', '\u202eemcA', 'Ac\nme', '']) {
      expect(paymentDetails.safeParse({ ...base, payee, reference: '' }).success).toBe(false);
    }
  });
});

describe('payment details', () => {
  const key = generateSigningKey();
  const share = toBase64Url(randomBytes(16));
  const details: PaymentDetails = {
    payee: 'Acme Ltd',
    account: { kind: 'iban', iban: 'DE89370400440532013000' },
    amount: '1,250.00 EUR',
    reference: 'Invoice 42',
  };
  const other: PaymentDetails['account'] = { kind: 'iban', iban: 'GB82WEST12345698765432' };
  const open = (signer = key, change: Partial<PaymentDetails> = {}) =>
    openPayment(signPayment(signer, share, { ...details, ...change }).file, share);

  it('opens with the same words on both sides', async () => {
    const { file, payload } = signPayment(key, share, details);
    const opened = openPayment(file, share);
    expect(opened).toMatchObject({ details, publicKey: key.publicKey });
    expect(await confirmationWords(opened.publicKey, opened.payload)).toEqual(
      await confirmationWords(key.publicKey, payload),
    );
  });

  it('is refused when altered, replayed in another link or signed by a different key', () => {
    const { file } = signPayment(key, share, details);
    const signed = JSON.parse(fromUtf8(file)) as Record<string, string>;
    const change = (fields: Record<string, string>): Bytes =>
      utf8(JSON.stringify({ ...signed, ...fields }));

    const swapped = Buffer.from(signed.payload ?? '', 'base64url')
      .toString()
      .replace('DE89370400440532013000', 'GB82WEST12345698765432');
    const attacks = [
      change({ payload: toBase64Url(utf8(swapped)) }),
      change({ publicKey: toBase64Url(generateSigningKey().publicKey) }),
      change({ signature: toBase64Url(randomBytes(64)) }),
    ];
    for (const attack of attacks) {
      expect(() => openPayment(attack, share)).toThrow(code('bad_signature'));
    }
    expect(() => openPayment(file, toBase64Url(randomBytes(16)))).toThrow(code('bad_signature'));
    expect(() => openPayment(utf8('not payment details'), share)).toThrow(code('corrupt'));
  });

  it('shows different words when someone signs their own details instead', async () => {
    const mine = open();
    const forged = open(generateSigningKey());
    const [a, b] = await Promise.all(
      [mine, forged].map(({ publicKey, payload }) => confirmationWords(publicKey, payload)),
    );
    expect(a).not.toEqual(b);
  });

  it('warns when the account or the key changed since it was confirmed', () => {
    const known = [toKnownPayee(open())];
    const before = known[0];
    const thief = generateSigningKey();
    expect(checkPayee(open(), [])).toEqual({ result: 'new' });
    expect(checkPayee(open(key, { amount: '9' }), known)).toEqual({ result: 'same', before });
    expect(checkPayee(open(key, { account: other }), known)).toEqual({
      result: 'account_changed',
      before,
    });
    expect(checkPayee(open(thief, { payee: 'ACME, Ltd.', account: other }), known)).toEqual({
      result: 'key_changed',
      before,
    });
    expect(checkPayee(open(thief, { payee: 'Someone' }), known)).toEqual({
      result: 'key_changed',
      before,
    });
    expect(checkPayee(open(thief, { payee: 'Someone', account: other }), known)).toEqual({
      result: 'new',
    });
  });

  it('goes by the latest confirmation, so an old account cannot quietly come back', () => {
    const old = { ...toKnownPayee(open()), confirmedAt: '2026-01-01T00:00:00.000Z' };
    const now = toKnownPayee(open(key, { account: other }));
    expect(checkPayee(open(), [old, now])).toEqual({ result: 'account_changed', before: now });
  });

  it('keeps confirmations readable only as written', () => {
    const known = toKnownPayee(open());
    expect(decodeKnownPayee(encodeKnownPayee(known))).toEqual(known);
    expect(() => decodeKnownPayee(utf8('{"v":1}'))).toThrow(code('corrupt'));
  });
});
