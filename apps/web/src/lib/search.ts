export interface Option {
  value: string;
  label: string;
  /** Other words that find it. */
  also?: string;
}

/** Lower case, without accents, and with one space between words: "Côte d’Ivoire" is "cote d ivoire". */
export const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** 0 is best: the name starts with it, then each typed word starts a word, then other names. */
function rank(option: Option, typed: string): number | null {
  const label = plain(option.label);
  if (label.startsWith(typed)) return 0;
  const startsAWord = (text: string): boolean =>
    typed.split(' ').every((part) => ` ${text}`.includes(` ${part}`));
  if (startsAWord(label)) return 1;
  return startsAWord(`${label} ${plain(option.also ?? '')}`) ? 2 : null;
}

/** The options that fit what was typed, the closest first and otherwise in their own order. */
export function search<T extends Option>(options: readonly T[], text: string): T[] {
  const typed = plain(text);
  if (!typed) return [...options];
  return options
    .map((option) => ({ option, rank: rank(option, typed) }))
    .filter((found): found is { option: T; rank: number } => found.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map(({ option }) => option);
}
