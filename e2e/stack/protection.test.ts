import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { randomBytes, toBase64Url } from '@sealhand/crypto';
import { expect, it } from 'vitest';
import { newEmail } from './mail.ts';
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
const moderate = async (...args: string[]): Promise<string> =>
  (await promisify(execFile)('pnpm', ['moderate', ...args], { cwd: root })).stdout;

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

it('a reported file is taken down, and its sender is told why they cannot send', async () => {
  const [sender, reader] = [new Visitor(), new Visitor()];
  await signUp(sender);
  const file = share();
  await sender.must('POST', '/shares', file);
  const { linkToken } = file;
  const report = { linkToken, reason: 'fraud', details: 'Pretends to be my bank.' };
  await reader.must('POST', `/shares/${file.id}/report`, report);
  expect(await moderate('reports')).toContain(file.id);

  await moderate('takedown', file.id);
  expect(await reader.failure('POST', `/shares/${file.id}/peek`, { linkToken })).toBe('gone');
  expect(await sender.failure('POST', '/shares', share())).toBe('blocked');
  const { shares } = await sender.must<{ shares: { state: string }[] }>('GET', '/account/shares');
  expect(shares.map(({ state }) => state)).toEqual(['removed']);
  // Others are not affected.
  expect(await reader.failure('POST', '/shares', share())).toBeNull();
});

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
