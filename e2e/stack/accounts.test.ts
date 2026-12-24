import {
  fromBase64Url,
  openVault,
  passwordKeys,
  recoveryKeys,
  rewrapVault,
  toBase64Url,
  randomBytes,
  createLink,
} from '@sealhand/crypto';
import type { PasswordSettings, VaultResponse } from '@sealhand/shared';
import { describe, expect, it } from 'vitest';
import { emailedCode, newEmail } from './mail.ts';
import { accountRequest, newPassword, signUp, Visitor } from './visitor.ts';

const open = async (
  reply: VaultResponse,
  by: 'password' | 'recovery',
  wrapKey: Uint8Array<ArrayBuffer>,
) =>
  openVault(
    reply.accountRef,
    {
      byPassword: fromBase64Url(reply.sealedVaultKey),
      byRecovery: fromBase64Url(reply.sealedVaultKey),
      identity: fromBase64Url(reply.sealedIdentity),
      signingKey: fromBase64Url(reply.sealedSigningKey),
    },
    by,
    wrapKey,
  );

describe('an account', () => {
  it('opens its vault on another device with just the email and password', async () => {
    const person = await signUp(new Visitor());
    const laptop = new Visitor();
    const settings = await laptop.must<PasswordSettings>('POST', '/account/sign-in/settings', {
      email: person.email.toUpperCase(),
    });
    const keys = await passwordKeys(person.password, fromBase64Url(settings.salt));
    const reply = await laptop.must<VaultResponse>('POST', '/account/sign-in', {
      email: person.email,
      authSecret: keys.authSecret,
    });
    expect(await open(reply, 'password', keys.wrapKey)).toEqual(person.vault);
    expect(await laptop.must('GET', '/account')).toMatchObject({ email: person.email });
  });

  it('recovers with the emailed code and recovery key, and ends old sessions', async () => {
    const old = new Visitor();
    const person = await signUp(old);
    const visitor = new Visitor();
    expect(await visitor.verifyEmail(person.email)).toEqual({ hasAccount: true });
    const { recoveryToken, wrapKey } = await recoveryKeys(person.recoveryKey);
    const reply = await visitor.must<VaultResponse>('POST', '/account/recover', { recoveryToken });
    const vault = await open(reply, 'recovery', wrapKey);
    expect(vault).toEqual(person.vault);

    const password = await newPassword('a brand new password', (key) =>
      rewrapVault(person.accountRef, vault, 'password', key),
    );
    await visitor.must('POST', '/account/reset-password', { recoveryToken, password });
    expect(await visitor.failure('GET', '/account/vault')).toBeNull();
    expect(await old.failure('GET', '/account/vault')).toBe('unauthenticated');
    await new Visitor().signIn(person.email, 'a brand new password');
    await expect(new Visitor().signIn(person.email, person.password)).rejects.toThrow(/401/);
  });

  it('changes password only with the current one', async () => {
    const visitor = new Visitor();
    const person = await signUp(visitor);
    const other = new Visitor();
    await other.signIn(person.email, person.password);
    const password = await newPassword('next password', (key) =>
      rewrapVault(person.accountRef, person.vault, 'password', key),
    );
    const change = (currentAuthSecret: string) =>
      visitor.failure('POST', '/account/password', { currentAuthSecret, password });
    expect(await change(toBase64Url(randomBytes(32)))).toBe('invalid_credentials');
    expect(await change(await visitor.authSecret(person.email, person.password))).toBeNull();
    expect(await visitor.failure('GET', '/account/vault')).toBeNull();
    expect(await other.failure('GET', '/account/vault')).toBe('unauthenticated');
    await new Visitor().signIn(person.email, 'next password');
  });

  it('signs out for good, even if the cookie was copied', async () => {
    const visitor = new Visitor();
    await signUp(visitor);
    const thief = new Visitor();
    thief.cookie = visitor.cookie;
    await visitor.must('POST', '/account/sign-out');
    expect(visitor.cookie).toBe('');
    expect(await thief.failure('GET', '/account/vault')).toBe('unauthenticated');
  });

  it('is deleted with everything in it, and the address can sign up again', async () => {
    const visitor = new Visitor();
    const person = await signUp(visitor);
    const wrong = { currentAuthSecret: toBase64Url(randomBytes(32)) };
    expect(await visitor.failure('POST', '/account/delete', wrong)).toBe('invalid_credentials');
    const currentAuthSecret = await visitor.authSecret(person.email, person.password);
    await visitor.must('POST', '/account/delete', { currentAuthSecret });
    await expect(new Visitor().signIn(person.email, person.password)).rejects.toThrow(/401/);
    expect(await new Visitor().verifyEmail(person.email)).toEqual({ hasAccount: false });
  });
});

describe('someone who only reaches the inbox', () => {
  it('cannot open, take over or delete the account', async () => {
    const person = await signUp(new Visitor());
    const thief = new Visitor();
    await thief.verifyEmail(person.email);
    expect(await thief.failure('GET', '/account/vault')).toBe('unauthenticated');
    expect(await thief.failure('GET', '/account/shares')).toBe('unauthenticated');
    const { request } = await accountRequest(person.email, 'thief password');
    expect(await thief.failure('POST', '/account', request)).toBe('conflict');
    const recoveryToken = toBase64Url(randomBytes(32));
    expect(await thief.failure('POST', '/account/recover', { recoveryToken })).toBe(
      'wrong_recovery_key',
    );
    const reset = { recoveryToken, password: request.password };
    expect(await thief.failure('POST', '/account/reset-password', reset)).toBe(
      'wrong_recovery_key',
    );
    const { authSecret } = request.password;
    expect(await thief.failure('POST', '/account/delete', { currentAuthSecret: authSecret })).toBe(
      'unauthenticated',
    );
    await new Visitor().signIn(person.email, person.password);
  });

  it('cannot create an account for a different address', async () => {
    const thief = new Visitor();
    await thief.verifyEmail(newEmail());
    const { request } = await accountRequest(newEmail(), 'password');
    expect(await thief.failure('POST', '/account', request)).toBe('bad_request');
  });
});

describe('someone probing for accounts', () => {
  it('gets the same shape of answer for real and unknown addresses', async () => {
    const person = await signUp(new Visitor());
    const probe = new Visitor();
    const ask = (email: string) =>
      probe.must<PasswordSettings>('POST', '/account/sign-in/settings', { email });
    const unknown = newEmail();
    const [real, made, again] = [await ask(person.email), await ask(unknown), await ask(unknown)];
    expect(made).toEqual(again);
    expect(Object.keys(made)).toEqual(Object.keys(real));
    expect(made.salt).toHaveLength(real.salt.length);
    const attempt = (email: string) =>
      probe.call('POST', '/account/sign-in', { email, authSecret: toBase64Url(randomBytes(32)) });
    const answers = await Promise.all(
      [person.email, unknown].map(async (email) => {
        const response = await attempt(email);
        const { error } = (await response.json()) as { error: { code: string; message: string } };
        return [response.status, error.code, error.message];
      }),
    );
    expect(answers[0]).toEqual(answers[1]);
  });

  it('is stopped after ten guesses, without locking the owner out', async () => {
    const person = await signUp(new Visitor());
    const guesser = new Visitor();
    const guess = () =>
      guesser.failure('POST', '/account/sign-in', {
        email: person.email,
        authSecret: toBase64Url(randomBytes(32)),
      });
    for (let i = 0; i < 10; i++) expect(await guess()).toBe('invalid_credentials');
    expect(await guess()).toBe('rate_limited');
    await new Visitor().signIn(person.email, person.password);
  });
});

it('accepts each emailed code once', async () => {
  const email = newEmail();
  const visitor = new Visitor();
  await visitor.must('POST', '/account/code', { email });
  const code = await emailedCode(email);
  const verify = (value: string) =>
    visitor.failure('POST', '/account/code/verify', { email, code: value });
  expect(await verify(code === '00000000' ? '00000001' : '00000000')).toBe('invalid_code');
  expect(await verify(code)).toBeNull();
  expect(await verify(code)).toBe('invalid_code');
});

it('lets an account send larger files, see them, and revoke them', async () => {
  const [ana, ben] = [new Visitor(), new Visitor()];
  await signUp(ana);
  await signUp(ben);
  const link = await createLink();
  const size = 40 * 1024 * 1024;
  const share = {
    id: link.shareId,
    manageToken: toBase64Url(randomBytes(32)),
    ...link.tokens,
    sealedIdentity: toBase64Url(link.sealedIdentity),
    size,
    ageSeconds: 7 * 24 * 3600,
  };
  expect(await new Visitor().failure('POST', '/shares', share)).toBe('too_large');
  await ana.must('POST', '/shares', share);
  const { shares } = await ana.must<{ shares: { id: string }[] }>('GET', '/account/shares');
  expect(shares.map((item) => item.id)).toEqual([link.shareId]);
  expect(await ben.must('GET', '/account/shares')).toEqual({ shares: [], next: null });
  expect(await ben.failure('DELETE', `/account/shares/${link.shareId}`)).toBe('not_found');
  await ana.must('DELETE', `/account/shares/${link.shareId}`);
});
