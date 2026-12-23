/**
 * Who runs this site and where. Square brackets and `.example` mark what still has to be filled in.
 * `pnpm release:check` fails while any are left.
 */
export const SITE = {
  origin: 'https://sealhand.example',
  source: 'https://github.com/a-sami-rajpoot-1419/SecureVault',
  /** When people should stop trusting security.txt. Renew it before then. */
  securityContactExpires: '2027-12-01T00:00:00Z',
} as const;

export const OPERATOR = {
  name: '[Legal name or company]',
  address: '[Postal address]',
  country: '[Country]',
  email: '[Contact email]',
  region: '[Database region]',
} as const;

export const hasPlaceholders = Object.values(OPERATOR).some((value) => value.startsWith('['));

/** Replaces {name}, {email} and the other operator details in a text. */
export const fillIn = (text: string): string =>
  text.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const value = Object.entries({ ...OPERATOR, source: SITE.source }).find(
      ([k]) => k === key,
    )?.[1];
    if (!value) throw new Error(`Unknown detail in a text: ${key}`);
    return value;
  });
