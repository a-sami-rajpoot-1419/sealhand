import { wordlist } from '@scure/bip39/wordlists/english.js';
import { randomBytes } from './bytes.ts';

const WORDS = 6;

/** Six random words from a list of 2048: 66 bits, and still easy to type or read out. */
export function suggestPassword(): string {
  // The list length divides 2^16 exactly, so every word is equally likely.
  const picks = new Uint16Array(randomBytes(WORDS * 2).buffer);
  return Array.from(picks, (pick) => wordlist[pick % wordlist.length]).join('-');
}
