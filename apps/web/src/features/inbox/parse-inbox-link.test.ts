import { expect, it } from 'vitest';
import { parseInboxLink } from './use-inbox-target';

const ID = 'AAAAAAAAAAAAAAAAAAAAAA';

it('takes a whole inbox link of this site and nothing else', () => {
  const { origin } = window.location;
  expect(parseInboxLink(` ${origin}/to/${ID}#print `)).toEqual({ id: ID, fragment: '#print' });
  for (const wrong of [
    '',
    'hello',
    `${origin}/to/${ID}`,
    `${origin}/s/${ID}#key`,
    `${origin}/to/short#print`,
    `https://sealhand.example/to/${ID}#print`,
  ]) {
    expect(parseInboxLink(wrong), wrong).toBeNull();
  }
});
