import { z } from 'zod';
import { LIMITS } from './limits.ts';

const bytes = (min: number, max: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .min(Math.ceil((min * 4) / 3))
    .max(Math.ceil((max * 4) / 3));

export const shareId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
/** 32 random or derived bytes, base64url. */
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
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
  sealedIdentity: bytes(30, 512),
  sealedLabel: bytes(29, 1024).optional(),
  size: z.number().int().positive(),
  maxOpens: z.number().int().min(1).max(100).optional(),
  ageSeconds: z.number().int().min(300).max(LIMITS.account.maxAgeSeconds),
});
export type CreateShareRequest = z.infer<typeof createShareRequest>;

export const createShareResponse = z.object({ expiresAt: z.iso.datetime() });

export const completeShareRequest = z.strictObject({ sealedMetadata: bytes(1, 8192) });

export const peekShareRequest = z.strictObject({ linkToken: token });
export const peekShareResponse = z.object({
  passwordSalt: z.string().nullable(),
  size: z.number(),
  expiresAt: z.iso.datetime(),
  opensLeft: z.number().nullable(),
  lockedForSeconds: z.number(),
});
export type PeekShareResponse = z.infer<typeof peekShareResponse>;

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
