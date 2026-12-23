import { createHash } from 'node:crypto';
import {
  createLink,
  decryptFile,
  decryptMetadata,
  encryptFile,
  fromBase64Url,
  linkKeys,
  openLink,
  randomBytes,
  toBase64Url,
} from '@sealhand/crypto';
import { LIMITS, type OpenShareResponse } from '@sealhand/shared';
import { expect, inject, it } from 'vitest';
import { signUp, Visitor } from './visitor.ts';

const MB = 1024 * 1024;
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const streamOf = (blob: Blob): ReadableStream<Uint8Array> => blob.stream();
const collect = async (stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(
    await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer(),
  );

it('carries a 50 MB password-protected file through real storage, once, unchanged', async () => {
  const sender = new Visitor();
  await signUp(sender);
  const plain = new Uint8Array(50 * MB);
  for (let at = 0; at < plain.length; at += 65536) plain.set(randomBytes(65536), at);

  const password = { password: 'open sesame', salt: randomBytes(16) };
  const link = await createLink(password);
  const file = await encryptFile(
    streamOf(new Blob([plain])),
    { name: 'plans.zip', type: 'application/zip' },
    link.keys.recipient,
  );
  const bytes = await collect(file.stream);
  const manageToken = toBase64Url(randomBytes(32));
  await sender.must('POST', '/shares', {
    id: link.shareId,
    manageToken,
    ...link.tokens,
    passwordSalt: toBase64Url(password.salt),
    sealedIdentity: toBase64Url(link.sealedIdentity),
    size: bytes.length,
    maxOpens: 1,
    ageSeconds: 3600,
  });
  const base = `${inject('api')}/shares/${link.shareId}`;
  const headers = { origin: 'http://localhost:5173', authorization: `Bearer ${manageToken}` };
  const count = Math.ceil(bytes.length / LIMITS.partBytes);
  for (let part = 0; part < count; part++) {
    const body = bytes.slice(part * LIMITS.partBytes, (part + 1) * LIMITS.partBytes);
    const put = await fetch(`${base}/parts/${part}`, { method: 'PUT', headers, body });
    expect(put.status).toBe(204);
  }
  const done = await fetch(`${base}/complete`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ sealedMetadata: toBase64Url(await file.metadata) }),
  });
  expect(done.status).toBe(204);

  const receiver = new Visitor();
  const opened = await receiver.must<OpenShareResponse>(
    'POST',
    `/shares/${link.shareId}/open`,
    link.tokens,
  );
  const parts: ArrayBuffer[] = [];
  for (let part = 0; part < opened.partCount; part++) {
    const got = await fetch(`${base}/parts/${part}`, {
      headers: { authorization: `Bearer ${opened.grantToken}` },
    });
    expect(got.status).toBe(200);
    parts.push(await got.arrayBuffer());
  }
  const sealedIdentity = fromBase64Url(opened.sealedIdentity);
  const { wrapKey } = await linkKeys(link.secret, password);
  const { identity } = await openLink(link.shareId, wrapKey, sealedIdentity);
  const details = await decryptMetadata(fromBase64Url(opened.sealedMetadata), identity);
  expect(details.name).toBe('plans.zip');
  const received = await collect(await decryptFile(streamOf(new Blob(parts)), identity, details));
  expect(sha256(received)).toBe(sha256(plain));
  expect(await receiver.failure('POST', `/shares/${link.shareId}/open`, link.tokens)).toBe('gone');
});
