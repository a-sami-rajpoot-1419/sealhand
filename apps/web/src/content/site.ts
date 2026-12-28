/**
 * Who runs this site and where. Square brackets and `.example` mark what still has to be filled in.
 * `pnpm release:check` fails while any are left.
 */
export const SITE = {
  origin: 'https://sealhand.abdulsamibinanwar.workers.dev',
  source: 'https://github.com/a-sami-rajpoot-1419/sealhand',
  /** Google's proof that the operator owns the site. Public, and must stay for as long as it is used. */
  googleVerification: 'O1s8FxpHoBTu-6OrTVII57MXvMSsV9fdOcjnWwu6UHY',
  /** When people should stop trusting security.txt. Renew it before then. */
  securityContactExpires: '2027-12-01T00:00:00Z',
} as const;

export const OPERATOR = {
  name: 'Abdul Sami',
  country: 'Pakistan',
  email: 'abdulsamibinanwar2205@gmail.com',
  /** Where the database is. */
  region: 'Ireland',
} as const;

/** Shown in the footer and on the About page. */
export const PROFILES = [
  { name: 'Portfolio', url: 'https://abdulsamibinanwar.vercel.app' },
  { name: 'GitHub', url: 'https://github.com/a-sami-rajpoot-1419' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/abdul-sami-x1419' },
  { name: 'X', url: 'https://x.com/AbdulSamiRajpo3' },
] as const;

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
