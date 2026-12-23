import { z } from './zod-config.ts';
import { token } from './fields.ts';

export const REPORT_REASONS = ['malware', 'fraud', 'illegal', 'copyright', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_LIMITS = { details: 2000, contact: 254 } as const;

/** What someone tells us about a file. Unlike the file itself, we can read this. */
export const reportRequest = z.strictObject({
  /** Proves the reporter holds the link, and opens nothing. Left out for a file in one's inbox. */
  linkToken: token.optional(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().min(1).max(REPORT_LIMITS.details).optional(),
  contact: z.string().trim().pipe(z.email().max(REPORT_LIMITS.contact)).optional(),
});
export type ReportRequest = z.infer<typeof reportRequest>;
