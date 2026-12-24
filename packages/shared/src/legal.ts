import { z } from './zod-config.ts';

/**
 * The newest version of each legal text. The database lists the same versions with a hash of the
 * text, and a test compares them, so no text can change without a new version.
 */
export const LEGAL_VERSIONS = {
  terms: '2026-12-25',
  'acceptable-use': '2026-12-25',
  privacy: '2026-12-26',
  cookies: '2026-12-26',
  takedown: '2026-12-26',
  subprocessors: '2026-12-26',
  security: '2026-12-23',
} as const;
export type LegalId = keyof typeof LEGAL_VERSIONS;

/** The texts a person agrees to. The others only inform. */
export const AGREEMENTS = ['terms', 'acceptable-use'] as const;

export const acceptedLegal = z.strictObject({
  terms: z.iso.date(),
  'acceptable-use': z.iso.date(),
});
export type AcceptedLegal = z.infer<typeof acceptedLegal>;

export const acceptLegalRequest = z.strictObject({ accepted: acceptedLegal });
/** Agreements with a newer version than the one this person accepted. */
export const pendingLegalResponse = z.object({ pending: z.array(z.string()) });

export const CURRENT_AGREEMENTS: AcceptedLegal = {
  terms: LEGAL_VERSIONS.terms,
  'acceptable-use': LEGAL_VERSIONS['acceptable-use'],
};
