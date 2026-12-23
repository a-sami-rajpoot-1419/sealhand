import {
  checkInboxKey,
  checkReceipt,
  createInboxItem,
  createLink,
  decryptFile,
  decryptMetadata,
  encryptFile,
  type ExpectedReceipt,
  extendLog,
  fromBase64Url,
  generateKeyPair,
  inboxFingerprint,
  LOG_START,
  type LoggedReceipt,
  openInboxItem,
  randomBytes,
  receiptKey,
  signReceipt,
  toBase64Url,
  utf8,
} from '@sealhand/crypto';
import type {
  Checkpoint,
  ListInboxResponse,
  ListReceiptsResponse,
  OpenShareResponse,
} from '@sealhand/shared';
import { expect, inject, it } from 'vitest';
import { signUp, Visitor } from './visitor.ts';
import { cleanUp } from './worker.ts';

const newToken = (): string => toBase64Url(randomBytes(32));
const text = async (stream: ReadableStream<Uint8Array>): Promise<string> =>
  new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).text();

async function seal(content: string, name: string, recipient: string) {
  const source = new Blob([content]).stream();
  const file = await encryptFile(source, { name, type: 'text/plain' }, recipient);
  const body = await new Response(file.stream as ReadableStream<Uint8Array<ArrayBuffer>>).blob();
  return { body, metadata: toBase64Url(await file.metadata), digest: await file.digest };
}

async function upload(id: string, manageToken: string, body: Blob, sealedMetadata: string) {
  const headers = { origin: 'http://localhost:5173', authorization: `Bearer ${manageToken}` };
  const put = await fetch(`${inject('api')}/shares/${id}/parts/0`, {
    method: 'PUT',
    headers,
    body,
  });
  expect(put.status).toBe(204);
  const done = await fetch(`${inject('api')}/shares/${id}/complete`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ sealedMetadata }),
  });
  expect(done.status).toBe(204);
}

const download = async (id: string, grantToken: string): Promise<Response> =>
  fetch(`${inject('api')}/shares/${id}/parts/0`, {
    headers: { authorization: `Bearer ${grantToken}` },
  });

const postReceipt = (id: string, grantToken: string, json: unknown): Promise<Response> =>
  fetch(`${inject('api')}/shares/${id}/receipt`, {
    method: 'POST',
    headers: {
      origin: 'http://localhost:5173',
      authorization: `Bearer ${grantToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(json),
  });

it('delivers a file to an inbox that only its owner can open', async () => {
  const owner = new Visitor();
  const { vault } = await signUp(owner);
  const inbox = toBase64Url(randomBytes(16));
  await owner.must('PUT', '/account/inbox', { id: inbox });
  const fragment = toBase64Url(await inboxFingerprint(vault.keys.recipient));

  const sender = new Visitor();
  const { recipient } = await sender.must<{ recipient: string }>('GET', `/inboxes/${inbox}`);
  await checkInboxKey(recipient, fragment);
  const note = { from: 'Ana', message: 'The lease' };
  const item = await createInboxItem(recipient, note);
  const file = await seal('signed lease', 'lease.txt', item.keys.recipient);
  const manageToken = newToken();
  await sender.must('POST', `/inboxes/${inbox}/items`, {
    id: item.shareId,
    manageToken,
    sealedIdentity: toBase64Url(item.sealedIdentity),
    size: file.body.size,
  });
  await upload(item.shareId, manageToken, file.body, file.metadata);

  const other = new Visitor();
  await signUp(other);
  const open = `/account/inbox/items/${item.shareId}/open`;
  expect(await other.failure('POST', open)).toBe('not_found');
  expect(await new Visitor().failure('POST', open)).toBe('unauthenticated');

  const { items } = await owner.must<ListInboxResponse>('GET', '/account/inbox/items');
  const [listed] = items;
  if (!listed) throw new Error('nothing arrived');
  const opened = await openInboxItem(
    listed.id,
    fromBase64Url(listed.sealedIdentity),
    vault.keys.identity,
  );
  expect(opened.note).toEqual(note);
  const { identity } = opened.keys;
  const details = await decryptMetadata(fromBase64Url(listed.sealedMetadata), identity);
  const { grantToken } = await owner.must<{ grantToken: string }>('POST', open);
  const { body } = await download(listed.id, grantToken);
  if (!body) throw new Error('no body');
  expect(await text(await decryptFile(body, identity, details))).toBe('signed lease');

  await owner.must('DELETE', `/account/inbox/items/${listed.id}`);
  await owner.must('DELETE', '/account/inbox');
  expect(await sender.failure('GET', `/inboxes/${inbox}`)).toBe('not_found');
});

interface Opened {
  share: string;
  identity: string;
  tokens: { linkToken: string; accessToken: string };
  grantToken: string;
  expected: ExpectedReceipt;
}

async function sendAndOpen(sender: Visitor): Promise<Opened> {
  const link = await createLink();
  const file = await seal('hello', 'a.txt', link.keys.recipient);
  const { publicKey } = await receiptKey(link.keys.identity);
  const manageToken = newToken();
  await sender.must('POST', '/shares', {
    id: link.shareId,
    manageToken,
    ...link.tokens,
    sealedIdentity: toBase64Url(link.sealedIdentity),
    size: file.body.size,
    ageSeconds: 3600,
    receiptKey: toBase64Url(publicKey),
  });
  await upload(link.shareId, manageToken, file.body, file.metadata);
  const visitor = new Visitor();
  const peek = await visitor.must<{ receipt: boolean }>('POST', `/shares/${link.shareId}/peek`, {
    linkToken: link.tokens.linkToken,
  });
  expect(peek.receipt, 'the opener is told first').toBe(true);
  const { grantToken } = await visitor.must<OpenShareResponse>(
    'POST',
    `/shares/${link.shareId}/open`,
    link.tokens,
  );
  const expected = { share: link.shareId, digest: file.digest, publicKey };
  const { identity } = link.keys;
  return { share: link.shareId, identity, tokens: link.tokens, grantToken, expected };
}

async function openAgain({ share, tokens }: Opened): Promise<string> {
  const reply = await new Visitor().must<OpenShareResponse>(
    'POST',
    `/shares/${share}/open`,
    tokens,
  );
  return reply.grantToken;
}

const listed = async (sender: Visitor, share: string): Promise<LoggedReceipt[]> => {
  const path = `/account/shares/${share}/receipts`;
  const { receipts } = await sender.must<ListReceiptsResponse>('GET', path);
  return receipts.map((receipt) => ({
    payload: fromBase64Url(receipt.payload),
    signature: fromBase64Url(receipt.signature),
    recordedAt: new Date(receipt.recordedAt),
    seq: receipt.seq,
    before: fromBase64Url(receipt.before),
    later: receipt.later.map(fromBase64Url),
    checkpoint: receipt.checkpoint && {
      seq: receipt.checkpoint.seq,
      head: fromBase64Url(receipt.checkpoint.head),
    },
  }));
};

it('records receipts that the sender can check against the public log', async () => {
  const sender = new Visitor();
  await signUp(sender);
  const first = await sendAndOpen(sender);
  const second = await sendAndOpen(sender);
  const sign = async ({ identity, share, expected, grantToken }: Opened) => {
    const { payload, signature } = await signReceipt(identity, share, expected.digest, grantToken);
    return { payload: toBase64Url(payload), signature: toBase64Url(signature) };
  };

  // Forged with another key, moved from another file, and sent without an opening.
  const forger = (await generateKeyPair()).identity;
  const attacks: [Opened, string, unknown][] = [
    [first, first.grantToken, await sign({ ...first, identity: forger })],
    [first, first.grantToken, await sign(second)],
    [first, second.grantToken, await sign(first)],
    [first, newToken(), await sign(first)],
  ];
  for (const [{ share }, grantToken, json] of attacks) {
    expect((await postReceipt(share, grantToken, json)).ok).toBe(false);
  }
  expect(await listed(sender, first.share)).toHaveLength(0);

  // The same file opened again: the first opening's receipt must not count for the second.
  const again = await openAgain(first);
  expect((await postReceipt(first.share, again, await sign(first))).ok).toBe(false);
  expect(await listed(sender, first.share)).toHaveLength(0);

  const json = await sign(first);
  for (let i = 0; i < 2; i++) {
    expect((await postReceipt(first.share, first.grantToken, json)).status).toBe(204);
  }
  await postReceipt(second.share, second.grantToken, await sign(second));
  await cleanUp(new URL(inject('api')).origin);

  const [receipt, ...more] = await listed(sender, first.share);
  if (!receipt) throw new Error('no receipt');
  expect(more, 'one opening gives one receipt').toHaveLength(0);
  await expect(checkReceipt(receipt, first.expected)).resolves.toMatchObject({ logged: true });
  await expect(checkReceipt(receipt, second.expected)).rejects.toThrow();
});

it('publishes a log that anyone can recompute', async () => {
  const visitor = new Visitor();
  const { checkpoints } = await visitor.must<{ checkpoints: Checkpoint[] }>(
    'GET',
    '/receipts/checkpoints',
  );
  const [newest] = checkpoints;
  if (!newest) throw new Error('no checkpoint');
  let head = LOG_START;
  let seq = 0;
  const seen = new Map<number, string>();
  for (;;) {
    const { entries } = await visitor.must<{ entries: string[] }>(
      'GET',
      `/receipts/log?after=${seq}`,
    );
    for (const entry of entries) {
      head = await extendLog(head, [fromBase64Url(entry)]);
      seen.set(++seq, toBase64Url(head));
    }
    if (entries.length === 0) break;
  }
  expect(seq).toBe(newest.seq);
  for (const checkpoint of checkpoints) expect(seen.get(checkpoint.seq)).toBe(checkpoint.head);
});

it('keeps confirmed payees sealed and private', async () => {
  const [ana, ben] = [new Visitor(), new Visitor()];
  await signUp(ana);
  await signUp(ben);
  const id = toBase64Url(randomBytes(16));
  const sealed = toBase64Url(randomBytes(300));
  await ana.must('POST', '/account/payees', { id, sealed });
  await ben.must('DELETE', `/account/payees/${id}`);
  expect(await ana.must('GET', '/account/payees')).toEqual({ payees: [{ id, sealed }] });
  expect(await ben.must('GET', '/account/payees')).toEqual({ payees: [] });
  const tooBig = { id: toBase64Url(randomBytes(16)), sealed: toBase64Url(utf8('x'.repeat(3000))) };
  expect(await ana.failure('POST', '/account/payees', tooBig)).toBe('bad_request');
});
