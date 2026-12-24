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

/**
 * What became of a file in an inbox: "deleted" by its owner, "taken_back" by the sender after it was
 * opened, or "removed" by us after a report. Only "ready" ones can still be opened.
 */
export const inboxState = z.enum(['ready', 'expired', 'deleted', 'taken_back', 'removed']);
export type InboxState = z.infer<typeof inboxState>;

export const listInboxResponse = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      state: inboxState,
      sealedIdentity: z.string(),
      sealedMetadata: z.string(),
      size: z.number(),
      opens: z.number(),
      openedAt: z.iso.datetime().nullable(),
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    }),
  ),
  next: z.iso.datetime().nullable(),
});
export type ListInboxResponse = z.infer<typeof listInboxResponse>;

export const openInboxItemResponse = z.object({ grantToken: token });

/** What a signed-in person sent to an inbox. Only their browser can read it. */
export const addSentNoteRequest = z.strictObject({ id: shareId, sealed: sealed(29, 2048) });
export const listSentNotesResponse = z.object({
  notes: z.array(z.object({ id: z.string(), sealed: z.string(), createdAt: z.iso.datetime() })),
  next: z.iso.datetime().nullable(),
});
export type ListSentNotesResponse = z.infer<typeof listSentNotesResponse>;
