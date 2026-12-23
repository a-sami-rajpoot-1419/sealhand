import { z } from './zod-config.ts';
import { sealed, shareId, token } from './fields.ts';

export const inboxResponse = z.object({ recipient: z.string() });

export const createInboxItemRequest = z.strictObject({
  id: shareId,
  manageToken: token,
  sealedIdentity: sealed(100, 8192),
  size: z.number().int().positive(),
});
export type CreateInboxItemRequest = z.infer<typeof createInboxItemRequest>;

/** The id is null while the inbox is switched off. */
export const myInboxResponse = z.object({ id: z.string().nullable() });
export const setInboxRequest = z.strictObject({ id: shareId });

export const listInboxResponse = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      sealedIdentity: z.string(),
      sealedMetadata: z.string(),
      size: z.number(),
      opens: z.number(),
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    }),
  ),
  next: z.iso.datetime().nullable(),
});
export type ListInboxResponse = z.infer<typeof listInboxResponse>;

export const openInboxItemResponse = z.object({ grantToken: token });
