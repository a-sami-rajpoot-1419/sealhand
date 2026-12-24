import { z } from './zod-config.ts';
import { sealed, shareId, token } from './fields.ts';
import { LIMITS } from './limits.ts';

export const partNumber = z.coerce.number().int().min(0).max(99);

export const createShareRequest = z.strictObject({
  id: shareId,
  manageToken: token,
  linkToken: token,
  accessToken: token,
  passwordSalt: z
    .string()
    .regex(/^[A-Za-z0-9_-]{22}$/)
    .optional(),
  sealedIdentity: sealed(30, 512),
  sealedLabel: sealed(29, 1024).optional(),
  size: z.number().int().positive(),
  maxOpens: z.number().int().min(1).max(100).optional(),
  /** Set when the sender wants signed receipts. */
  receiptKey: sealed(32).optional(),
  ageSeconds: z.number().int().min(300).max(LIMITS.account.maxAgeSeconds),
});
export type CreateShareRequest = z.infer<typeof createShareRequest>;

export const createShareResponse = z.object({ expiresAt: z.iso.datetime() });

export const completeShareRequest = z.strictObject({ sealedMetadata: sealed(1, 8192) });

export const peekShareRequest = z.strictObject({ linkToken: token });
export const peekShareResponse = z.object({
  passwordSalt: z.string().nullable(),
  size: z.number(),
  expiresAt: z.iso.datetime(),
  opensLeft: z.number().nullable(),
  lockedForSeconds: z.number(),
  /** Whether opening it sends the sender a receipt. */
  receipt: z.boolean(),
});
export type PeekShareResponse = z.infer<typeof peekShareResponse>;

/**
 * What became of a file: "guessed" means too many wrong passwords, "removed" means that we took it
 * down after a report.
 */
export const shareState = z.enum([
  'uploading',
  'ready',
  'consumed',
  'revoked',
  'expired',
  'removed',
  'guessed',
]);
export type ShareState = z.infer<typeof shareState>;

export const shareStatusResponse = z.object({
  state: shareState,
  opens: z.number(),
  maxOpens: z.number().nullable(),
  expiresAt: z.iso.datetime(),
});
export type ShareStatusResponse = z.infer<typeof shareStatusResponse>;

export const openShareRequest = z.strictObject({ linkToken: token, accessToken: token });
export const openShareResponse = z.object({
  /** Downloads parts for 30 minutes, so a dropped connection does not lose a one-time file. */
  grantToken: token,
  sealedIdentity: z.string(),
  sealedMetadata: z.string(),
  size: z.number(),
  partCount: z.number(),
});
export type OpenShareResponse = z.infer<typeof openShareResponse>;

export const partCount = (size: number): number => Math.ceil(size / LIMITS.partBytes);
