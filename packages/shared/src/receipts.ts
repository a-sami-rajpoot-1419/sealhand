import { z } from './zod-config.ts';
import { sealed } from './fields.ts';

export const addReceiptRequest = z.strictObject({
  payload: sealed(1, 1024),
  signature: sealed(64),
});

/** The parts of a receipt that the server can check. Both are base64url. */
export const receiptClaims = z.object({ share: z.string(), opening: z.string() });

const checkpoint = z.object({ seq: z.number(), head: z.string() });

export const listReceiptsResponse = z.object({
  receipts: z.array(
    z.object({
      payload: z.string(),
      signature: z.string(),
      recordedAt: z.iso.datetime(),
      seq: z.number(),
      before: z.string(),
      later: z.array(z.string()),
      checkpoint: checkpoint.nullable(),
    }),
  ),
});
export type ListReceiptsResponse = z.infer<typeof listReceiptsResponse>;

export const LOG_PAGE = 500;
export const logPosition = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const listCheckpointsResponse = z.object({
  checkpoints: z.array(checkpoint.extend({ createdAt: z.iso.datetime() })),
});
export type Checkpoint = z.infer<typeof listCheckpointsResponse>['checkpoints'][number];

/** Up to LOG_PAGE entries. Fewer means the newest checkpoint was reached. */
export const readLogResponse = z.object({ entries: z.array(z.string()) });
