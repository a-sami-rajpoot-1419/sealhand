import { describe, expect, it } from 'vitest';
import { type Kind, KINDS } from './account-kinds';
import { validate } from './validate';

const text = { payee: 'Ana Khan', amount: '', reference: '' };

describe('the payment form', () => {
  it.each(Object.keys(KINDS) as Kind[])('refuses our own example for %s', (kind) => {
    const values = Object.fromEntries(KINDS[kind].fields.map((f) => [f.name, f.example]));
    const { details, problems } = validate(text, kind, values);
    expect(details).toBeNull();
    expect(Object.values(problems)).toContain('That is only our example. Enter your own.');
  });

  it('has a message for every empty field', () => {
    const { details, problems } = validate({ ...text, payee: '' }, 'us', {});
    expect(details).toBeNull();
    expect(Object.keys(problems).toSorted()).toEqual(['account', 'payee', 'routing']);
  });

  it('gives the details in their short form', () => {
    const { details } = validate(text, 'iban', { iban: 'de89 3704 0044 0532 0130 00' });
    expect(details?.account).toEqual({ kind: 'iban', iban: 'DE89370400440532013000' });
  });
});
