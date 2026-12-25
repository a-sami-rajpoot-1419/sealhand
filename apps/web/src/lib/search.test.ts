import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '@/features/account/countries';
import { search } from './search.ts';

const find = (text: string): string[] => search(COUNTRIES, text).map(({ label }) => label);

describe('searching the countries', () => {
  it('shows all of them, by name, before anything is typed', () => {
    expect(find(' ')).toHaveLength(243);
    expect(find('')[0]).toBe('Afghanistan');
  });
  it('narrows down with every letter', () => {
    const counts = ['p', 'pa', 'pak'].map((text) => find(text).length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(find('pak')).toEqual(['Pakistan']);
  });
  it.each([
    ['PAKISTAN ', 'Pakistan'],
    ['kingdom', 'United Kingdom'],
    ['uk', 'United Kingdom'],
    ['usa', 'United States'],
    ['states united', 'United States'],
    ['uae', 'United Arab Emirates'],
    ['turkey', 'Türkiye'],
    ['cote', 'Côte d’Ivoire'],
    ['ivory', 'Côte d’Ivoire'],
    ['aland', 'Åland Islands'],
    ['reunion', 'Réunion'],
  ])('finds "%s"', (text, label) => {
    expect(find(text)).toContain(label);
  });
  it('puts names that start with the text first', () => {
    expect(find('united')[0]).toMatch(/^United/);
    expect(find('niger').slice(0, 2)).toEqual(['Niger', 'Nigeria']);
  });
  it('finds nothing for nonsense, also with signs that mean something to a search', () => {
    expect(find('zzz')).toEqual([]);
    expect(find('(.*zz')).toEqual([]);
  });
});
