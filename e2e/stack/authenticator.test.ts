import { randomBytes, recoveryKeys, rewrapVault, toBase64Url } from '@sealhand/crypto';
import type { AccountResponse, AuthenticatorSetup, OverviewResponse } from '@sealhand/shared';
import { describe, expect, it } from 'vitest';
import { emailedCode, newEmail } from './mail.ts';
import { authenticatorCode } from './totp.ts';
import { accountRequest, newPassword, type Person, signUp, Visitor } from './visitor.ts';

interface Protected {
  visitor: Visitor;
  person: Person;
  authSecret: string;
  secret: string;
  codes: string[];
}

/** Uses up the current code of the app. The ones before and after it are still free. */
async function withAuthenticator(): Promise<Protected> {
  const visitor = new Visitor();
  const person = await signUp(visitor);
  const authSecret = await visitor.authSecret(person.email, person.password);
  const { secret } = await visitor.must<AuthenticatorSetup>('POST', '/account/authenticator', {
    currentAuthSecret: authSecret,
  });
  const { codes } = await visitor.must<{ codes: string[] }>(
    'POST',
    '/account/authenticator/confirm',
    { currentAuthSecret: authSecret, code: authenticatorCode(secret) },
  );
  return { visitor, person, authSecret, secret, codes };
}

const signIn = ({ person, authSecret }: Protected, secondFactor?: string) =>
  new Visitor().failure('POST', '/account/sign-in', {
    email: person.email,
    authSecret,
    ...(secondFactor !== undefined && { secondFactor }),
  });

describe('an account with an authenticator', () => {
  it('asks for a code at sign-in, takes each one once, and never without the password', async () => {
    const account = await withAuthenticator();
    expect(await signIn(account)).toBe('second_factor_needed');
    expect(await signIn(account, '000000')).toBe('invalid_second_factor');
    const code = authenticatorCode(account.secret, 1);
    const wrong = { ...account, authSecret: toBase64Url(randomBytes(32)) };
    expect(await signIn(wrong, code)).toBe('invalid_credentials');
    expect(await signIn(account, code)).toBeNull();
    expect(await signIn(account, code)).toBe('invalid_second_factor');
  });

  it('opens with a backup code once, however it is typed', async () => {
    const account = await withAuthenticator();
    const [first = '', second = ''] = account.codes;
    expect(account.codes).toHaveLength(10);
    expect(new Set(account.codes).size).toBe(10);
    expect(await signIn(account, ` ${first.toUpperCase().replace('-', ' ')} `)).toBeNull();
    expect(await signIn(account, first)).toBe('invalid_second_factor');
    const details = await account.visitor.must<AccountResponse>('GET', '/account');
    expect(details).toMatchObject({ authenticator: true, backupCodesLeft: 9 });
    const confirmed = { currentAuthSecret: account.authSecret, secondFactor: second };
    const path = '/account/authenticator/backup-codes';
    const { codes } = await account.visitor.must<{ codes: string[] }>('POST', path, confirmed);
    expect(await signIn(account, account.codes[2])).toBe('invalid_second_factor');
    expect(await signIn(account, codes[0])).toBeNull();
  });

  it('asks for a code before anything that could take it over', async () => {
    const { visitor, person, authSecret, codes } = await withAuthenticator();
    const confirmed = { currentAuthSecret: authSecret };
    const password = await newPassword('another password', (key) =>
      rewrapVault(person.accountRef, person.vault, 'password', key),
    );
    const { request } = await accountRequest(person.email, 'unused password');
    const recovery = {
      sealedByRecovery: request.sealedByRecovery,
      recoveryToken: request.recoveryToken,
    };
    const requests: [string, object][] = [
      ['/account/password', { ...confirmed, password }],
      ['/account/recovery-key', { ...confirmed, ...recovery }],
      ['/account/email', { ...confirmed, email: newEmail(), code: '12345678' }],
      ['/account/authenticator/remove', confirmed],
      ['/account/authenticator/backup-codes', confirmed],
      ['/account/delete', confirmed],
    ];
    for (const [path, json] of requests) {
      expect([path, await visitor.failure('POST', path, json)]).toEqual([
        path,
        'second_factor_needed',
      ]);
    }
    const remove = { ...confirmed, secondFactor: codes[0] };
    await visitor.must('POST', '/account/authenticator/remove', remove);
    expect(
      await new Visitor().failure('POST', '/account/sign-in', { email: person.email, authSecret }),
    ).toBeNull();
  });

  it('asks for a code when the password is reset with the recovery key', async () => {
    const { person, codes } = await withAuthenticator();
    const visitor = new Visitor();
    await visitor.verifyEmail(person.email);
    const { recoveryToken } = await recoveryKeys(person.recoveryKey);
    const password = await newPassword('a brand new password', (key) =>
      rewrapVault(person.accountRef, person.vault, 'password', key),
    );
    const reset = (secondFactor?: string) =>
      visitor.failure('POST', '/account/reset-password', { recoveryToken, password, secondFactor });
    expect(await reset()).toBe('second_factor_needed');
    expect(await reset('zzzzz-zzzzz')).toBe('invalid_second_factor');
    expect(await reset(codes[0])).toBeNull();
    const { authSecret } = password;
    const again = { email: person.email, authSecret, secondFactor: codes[1] };
    expect(await new Visitor().failure('POST', '/account/sign-in', again)).toBeNull();
  });

  it('is not switched on by a wrong code, and can be set up again', async () => {
    const visitor = new Visitor();
    const person = await signUp(visitor);
    const currentAuthSecret = await visitor.authSecret(person.email, person.password);
    const start = () =>
      visitor.must<AuthenticatorSetup>('POST', '/account/authenticator', { currentAuthSecret });
    const confirm = (code: string) =>
      visitor.failure('POST', '/account/authenticator/confirm', { currentAuthSecret, code });
    expect(await confirm('123456')).toBe('conflict');
    const first = await start();
    expect(first.uri).toMatch(/^otpauth:\/\/totp\/Sealhand:/);
    expect(await confirm('000000')).toBe('invalid_second_factor');
    expect(await visitor.must('GET', '/account')).toMatchObject({ authenticator: false });
    const second = await start();
    expect(await confirm(authenticatorCode(first.secret))).toBe('invalid_second_factor');
    expect(await confirm(authenticatorCode(second.secret))).toBeNull();
    expect(await visitor.must('GET', '/account')).toMatchObject({ authenticator: true });
  });

  it('stops guessing after ten tries', async () => {
    const account = await withAuthenticator();
    const tries = [];
    for (let i = 0; i < 11; i++) tries.push(await signIn(account, String(100_000 + i)));
    expect(tries.at(0)).toBe('invalid_second_factor');
    expect(tries.at(-1)).toBe('rate_limited');
  });
});

describe('a new email address', () => {
  it('needs a code sent to it and the password, then replaces the old one', async () => {
    const visitor = new Visitor();
    const person = await signUp(visitor);
    const other = new Visitor();
    await other.signIn(person.email, person.password);
    const email = newEmail();
    const currentAuthSecret = await visitor.authSecret(person.email, person.password);
    await visitor.must('POST', '/account/code', { email });
    const code = await emailedCode(email);
    const change = (json: object) =>
      visitor.failure('POST', '/account/email', { currentAuthSecret, email, code, ...json });
    const wrong = { currentAuthSecret: toBase64Url(randomBytes(32)) };
    expect(await change(wrong)).toBe('invalid_credentials');
    expect(await change({ code: code === '00000000' ? '00000001' : '00000000' })).toBe(
      'invalid_code',
    );
    expect(await change({})).toBeNull();
    expect(await visitor.must('GET', '/account')).toMatchObject({ email });
    expect(await other.failure('GET', '/account')).toBe('unauthenticated');
    await new Visitor().signIn(email, person.password);
    await expect(new Visitor().signIn(person.email, person.password)).rejects.toThrow(/401/);
    expect(await new Visitor().verifyEmail(person.email)).toEqual({ hasAccount: false });
  });

  it('cannot be the address of another account', async () => {
    const visitor = new Visitor();
    const person = await signUp(visitor);
    const { email } = await signUp(new Visitor());
    const currentAuthSecret = await visitor.authSecret(person.email, person.password);
    await visitor.must('POST', '/account/code', { email });
    const change = { currentAuthSecret, email, code: await emailedCode(email) };
    expect(await visitor.failure('POST', '/account/email', change)).toBe('address_in_use');
    expect(await visitor.must('GET', '/account')).toMatchObject({ email: person.email });
  });
});

it('keeps a sealed name from the first moment, and counts for the overview', async () => {
  const visitor = new Visitor();
  const email = newEmail();
  await visitor.verifyEmail(email);
  const { request } = await accountRequest(email, 'correct horse battery');
  const sealedProfile = toBase64Url(randomBytes(60));
  await visitor.must('POST', '/account', { ...request, sealedProfile });
  expect(await visitor.must('GET', '/account')).toEqual({
    email,
    sealedProfile,
    authenticator: false,
    backupCodesLeft: 0,
  });
  const next = toBase64Url(randomBytes(70));
  await visitor.must('PUT', '/account/profile', { sealedProfile: next });
  expect(await visitor.must('GET', '/account')).toMatchObject({ sealedProfile: next });
  await visitor.must('POST', '/account/active');
  expect(await visitor.must<OverviewResponse>('GET', '/account/overview')).toMatchObject({
    activeLinks: 0,
    inboxWaiting: 0,
    usedBytes: 0,
    hasInbox: false,
  });
  expect(await new Visitor().failure('GET', '/account/overview')).toBe('unauthenticated');
});
