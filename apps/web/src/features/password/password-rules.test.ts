import { suggestPassword } from '@sealhand/crypto';
import { describe, expect, it } from 'vitest';
import { checkPassword, MAX_PASSWORD, passwordProblem } from './password-rules';

const EMAIL = 'samira.k@example.com';
const accepts = (password: string, kind: 'account' | 'link' = 'account') =>
  passwordProblem(password, kind, kind === 'account' ? EMAIL : null) === null;

describe('new passwords', () => {
  it.each([
    ['copper lantern orbit', true],
    ['MyRiver9Lamp!Stone', true],
    ['fourteen chars', false],
    ['x7#Lq9!vT2@pZ4&', true],
    ['samira.k-loves-tea', false],
    ['aaaaaaaaaaaaaaaaaaaa', false],
    ['abcabcabcabcabcabc', false],
    ['passwordpassword', false],
    ['P4ssw0rd-P4ssw0rd', false],
    ['1234567890123456', false],
    ['qwertyuiopasdfghjkl', false],
    ['mypassword20262026', false],
    ['correct horse battery staple', false],
  ])('for an account: %j', (password, accepted) => {
    expect(accepts(password)).toBe(accepted);
  });

  it.each([
    ['plum kettle', true],
    ['plum-ket', true],
    ['short', false],
    ['password', false],
    ['Password123!', false],
    ['p@ssw0rd', false],
    ['iloveyou1', false],
    ['87654321', false],
    ['24122026', false],
    ['1qaz2wsx', false],
    ['zyxwvuts', false],
  ])('for a link: %j', (password, accepted) => {
    expect(accepts(password, 'link')).toBe(accepted);
  });

  it('may be long, but not endless, and count characters as people see them', () => {
    const long = 'copper lantern orbit '.repeat(7);
    expect(accepts(`${long.slice(0, MAX_PASSWORD - 1)}x`)).toBe(true);
    expect(passwordProblem(`${long}x`, 'account', EMAIL)).toMatch(/at most 128/);
    expect(passwordProblem('🌊🌋🏔🌲🍄🌵🌻', 'link')).toMatch(/at least 8/);
  });

  it('show no tick before anything is typed, and one for each rule met', () => {
    const met = (password: string) =>
      checkPassword(password, 'account', EMAIL).map((check) => check.met);
    expect(met('')).toEqual([false, false, false]);
    expect(met('blue')).toEqual([false, true, true]);
    expect(met('samira.k samira')).toEqual([true, true, false]);
    expect(checkPassword('blue', 'link')).toHaveLength(2);
  });

  it('that we suggest always pass, and never repeat', () => {
    const seen = new Set(Array.from({ length: 200 }, suggestPassword));
    expect(seen.size).toBe(200);
    for (const password of seen) {
      expect(password).toMatch(/^[a-z]+(-[a-z]+){5}$/);
      expect(accepts(password)).toBe(true);
    }
  });
});
