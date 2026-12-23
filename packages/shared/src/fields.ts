import { z } from './zod-config.ts';

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const encodedLength = (bytes: number): number => Math.ceil((bytes * 4) / 3);

/** 16 random bytes, base64url. */
export const shareId = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
/** 32 random or derived bytes, base64url. */
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Bytes the server stores but cannot read, base64url. */
export const sealed = (minBytes: number, maxBytes = minBytes): z.ZodString =>
  z.string().regex(BASE64URL).min(encodedLength(minBytes)).max(encodedLength(maxBytes));
