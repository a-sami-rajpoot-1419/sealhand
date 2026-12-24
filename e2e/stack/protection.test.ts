import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  createLink,
  encryptFile,
  generateKeyPair,
  randomBytes,
  sealReportKey,
  toBase64Url,
} from '@sealhand/crypto';
import { expect, inject, it } from 'vitest';
import { newEmail } from './mail.ts';
import { setting } from './settings.ts';
import { accountRequest, signUp, Visitor } from './visitor.ts';

const token = (): string => toBase64Url(randomBytes(32));
const share = () => ({
  id: toBase64Url(randomBytes(16)),
  manageToken: token(),
  linkToken: token(),
  accessToken: token(),
  sealedIdentity: toBase64Url(randomBytes(106)),
  size: 10,
  ageSeconds: 300,
});

const root = fileURLToPath(new URL('../../', import.meta.url));
const storage = {
  SUPABASE_URL: setting('SUPABASE_URL'),
  SUPABASE_SECRET_KEY: setting('SUPABASE_SECRET_KEY'),
};
const moderate = async (args: string[], extra: NodeJS.Dict<string> = {}): Promise<string> => {
  const env = { ...process.env, ...storage, ...extra };
  return (await promisify(execFile)('pnpm', ['moderate', ...args], { cwd: root, env })).stdout;
};

it('a wrong password takes as long for a stranger as for a member', async () => {
  const { email } = await signUp(new Visitor());
  const time = async (address: string): Promise<number> => {
    const started = performance.now();
    const json = { email: address, authSecret: token() };
    const code = await new Visitor().failure('POST', '/account/sign-in', json);
    expect(code).toBe('invalid_credentials');
    return performance.now() - started;
  };
  const middle = (times: number[]): number => times.sort((a, b) => a - b)[4] ?? 0;
  const [member, stranger]: [number[], number[]] = [[], []];
  for (let i = 0; i < 9; i++) {
    member.push(await time(email));
    stranger.push(await time(newEmail()));
  }
  // It was 74 ms apart before the waiting time was evened out.
  expect(Math.abs(middle(member) - middle(stranger))).toBeLessThan(25);
});

it('a reported file is opened with the shared key, taken down, and only then its sender blocked', async () => {
  const [sender, reader] = [new Visitor(), new Visitor()];
  await signUp(sender);
  const [operator, link] = await Promise.all([generateKeyPair(), createLink()]);
  const text = 'Send your card number to this address.';
  const sealed = await encryptFile(
    new Blob([text]).stream(),
    { name: 'bank.txt', type: 'text/plain' },
    link.keys.recipient,
  );
  const body = await new Response(sealed.stream as ReadableStream<Uint8Array<ArrayBuffer>>).blob();
  const id = link.shareId;
  const manageToken = token();
  await sender.must('POST', '/shares', {
    id,
    manageToken,
    ...link.tokens,
    sealedIdentity: toBase64Url(link.sealedIdentity),
    size: body.size,
    ageSeconds: 3600,
  });
  const base = `${inject('api')}/shares/${id}`;
  const headers = { origin: 'http://localhost:5173', authorization: `Bearer ${manageToken}` };
  expect((await fetch(`${base}/parts/0`, { method: 'PUT', headers, body })).status).toBe(204);
  const metadata = JSON.stringify({ sealedMetadata: toBase64Url(await sealed.metadata) });
  const complete = await fetch(`${base}/complete`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: metadata,
  });
  expect(complete.status).toBe(204);
  const state = async (): Promise<unknown> => (await fetch(`${base}/status`, { headers })).json();
  expect(await state()).toMatchObject({ state: 'ready', opens: 0 });

  const { linkToken } = link.tokens;
  const report = { linkToken, reason: 'fraud', details: 'Pretends to be my bank.' };
  await reader.must('POST', `/shares/${id}/report`, report);
  await expect(moderate(['open', id])).rejects.toThrow('Nobody shared a key');
  await expect(moderate(['block', id])).rejects.toThrow('open the file');
  const key = await sealReportKey(id, link.keys.identity, operator.recipient);
  // One report per network, so the second comes from someone else.
  await new Visitor().must('POST', `/shares/${id}/report`, {
    ...report,
    sealedKey: toBase64Url(key),
  });

  const folder = await mkdtemp(join(tmpdir(), 'sealhand-review-'));
  try {
    const review = { REPORT_KEY: operator.identity, REVIEW_FOLDER: folder };
    expect(await moderate(['open', id], review)).toContain('bank.txt');
    expect(await readFile(join(folder, `${id}.suspect`), 'utf8')).toBe(text);
  } finally {
    await rm(folder, { recursive: true });
  }

  await moderate(['takedown', id]);
  expect(await reader.failure('POST', `/shares/${id}/peek`, { linkToken })).toBe('gone');
  expect(await state()).toMatchObject({ state: 'removed' });
  expect(await sender.failure('POST', '/shares', share())).toBeNull();
  await moderate(['block', id]);
  expect(await sender.failure('POST', '/shares', share())).toBe('blocked');
  // Others are not affected.
  expect(await reader.failure('POST', '/shares', share())).toBeNull();
  await moderate(['unblock', id]);
  expect(await sender.failure('POST', '/shares', share())).toBeNull();
}, 60_000);

it('an account needs an agreement to the current terms', async () => {
  const visitor = new Visitor();
  const email = newEmail();
  await visitor.verifyEmail(email);
  const { request } = await accountRequest(email, 'correct horse battery');
  const { accepted, ...without } = request;
  expect(await visitor.failure('POST', '/account', without)).toBe('bad_request');
  const old = { ...accepted, terms: '2020-01-01' };
  expect(await visitor.failure('POST', '/account', { ...request, accepted: old })).toBe(
    'bad_request',
  );
  await visitor.must('POST', '/account', request);
  expect(await visitor.must('GET', '/account/legal')).toEqual({ pending: [] });
});
