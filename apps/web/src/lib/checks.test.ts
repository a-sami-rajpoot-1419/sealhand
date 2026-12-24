import { describe, expect, it } from 'vitest';
import { emailProblem, secondFactorProblem } from './checks.ts';

describe('an email address', () => {
  it.each(['ana@gmail.com', ' Ana+tag@Mail.co.uk ', 'a.b@example.test', 'x@myexample.com'])(
    'accepts %s',
    (value) => {
      expect(emailProblem(value)).toBeNull();
    },
  );
  it.each(['', 'ana', 'ana@', 'ana@gmail', '@gmail.com', 'ana gmail.com'])(
    'refuses "%s"',
    (value) => {
      expect(emailProblem(value)).toMatch(/^(Enter your|That is not a full)/);
    },
  );
  it.each(['name@example.com', 'ANA@mail.example.org'])('does not take the example %s', (value) => {
    expect(emailProblem(value)).toContain('only an example');
  });
});

it('takes a code from an app or a backup code, however it is spaced', () => {
  expect(['123 456', 'abcde-fgh23', 'ABCDEFGH23'].map(secondFactorProblem)).toEqual([
    null,
    null,
    null,
  ]);
  expect(secondFactorProblem('12345')).toContain('6 digits');
});
